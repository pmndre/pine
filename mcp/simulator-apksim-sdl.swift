// A stand-in for SDL2 that apksim's engine loads through DROIDSIM_SDL2_LIB (the engine is signed
// with disable-library-validation and reads that variable for exactly this: which SDL2 to use).
//
// Why: headless apksim only offers frames through its Java control socket as full-size PNGs
// (~60-90 ms each, one request at a time). In window mode the engine's presenter hands every
// composited frame to SDL_UpdateTexture at vsync rate instead. This library implements the 36
// SDL functions the engine calls (as C functions, @_cdecl), shows no window, keeps the latest frame,
// and serves it on a Unix socket <instance>/frames.sock as a downscaled JPEG (ImageIO), only when
// it changed:
//
//   client: "frame <after-seq> <max-edge> <quality 1-100>\n"
//   server: "OK <seq> <width> <height> <bytes> <idle-ms>\n<jpeg>"  (waits up to 1.5 s for seq > after-seq)
//        or "SAME <seq> <idle-ms>\n"                              (nothing new in that time)
//   client: "stats\n"  ->  "STATS <seq> <width> <height> <presents> <idle-ms>\n"
// idle-ms: how long the screen has not changed.
//
// Virtualized: an instance nobody watched for 2 s presents at idleHz (4 a second), which slows the
// app's own rendering (its vsync comes from here); a request brings it back to 60 Hz at once.
// Cheap with many instances: a present that changes nothing costs a sparse hash; a changed one is
// scaled straight from the texture to the size a client asked for in the last 2 s (vImage, SIMD),
// with no full-size copy; nobody watching, it only marks the change. JPEGs are made on request.
//
// SDL's C structs are read and written by byte offset (their layout is C's, not Swift's), and the
// engine's texture and window handles are Swift objects passed as opaque pointers.
//
// macOS only (CoreGraphics/ImageIO/Accelerate). Built by mcp/simulator-apksim.ts on first use with
// swiftc as a dynamic library (scripts/helpers.mjs builds it for both kinds of Mac for the Pine app).
import Accelerate
import CoreGraphics
import Darwin
import Foundation
import ImageIO

/// Frames a second of an instance nobody watches (see "Virtualized" above).
private let idleHz: UInt64 = 4

// ---- locks (pthread, as the waits need condition variables with a deadline) ----------------------

private final class Mutex {
	let m = UnsafeMutablePointer<pthread_mutex_t>.allocate(capacity: 1)
	init() { pthread_mutex_init(m, nil) }
	func lock() { pthread_mutex_lock(m) }
	func unlock() { pthread_mutex_unlock(m) }
}

private final class Condition {
	let c = UnsafeMutablePointer<pthread_cond_t>.allocate(capacity: 1)
	init() { pthread_cond_init(c, nil) }
	func signal() { pthread_cond_signal(c) }
	func broadcast() { pthread_cond_broadcast(c) }
	func wait(_ m: Mutex) { pthread_cond_wait(c, m.m) }
	/// Waits at most `ns` nanoseconds (pthread wants a wall-clock deadline).
	func wait(_ m: Mutex, ns: UInt64) {
		var now = timespec()
		clock_gettime(CLOCK_REALTIME, &now)
		let wake = UInt64(now.tv_sec) * 1_000_000_000 + UInt64(now.tv_nsec) + ns
		var ts = timespec(tv_sec: Int(wake / 1_000_000_000), tv_nsec: Int(wake % 1_000_000_000))
		pthread_cond_timedwait(c, m.m, &ts)
	}
}

private func nowNs() -> UInt64 { clock_gettime_nsec_np(CLOCK_MONOTONIC) }

// ---- the engine's objects -----------------------------------------------------------------------

private final class Texture {
	let format: UInt32
	let w: Int
	let h: Int
	let pixels: UnsafeMutablePointer<UInt8> // w*h*4, the engine's bytes as they came
	init?(format: UInt32, w: Int, h: Int) {
		guard let p = calloc(w * h, 4) else { return nil }
		self.format = format
		self.w = w
		self.h = h
		pixels = p.assumingMemoryBound(to: UInt8.self)
	}
	deinit { free(pixels) }
}

private final class Window {
	var w: Int32
	var h: Int32
	init(w: Int32, h: Int32) {
		self.w = w
		self.h = h
	}
}

private final class Renderer {
	let window: Window?
	var current: Texture?
	init(window: Window?) { self.window = window }
}

private func object<T: AnyObject>(_ p: UnsafeMutableRawPointer?, _: T.Type) -> T? {
	p.map { Unmanaged<T>.fromOpaque($0).takeUnretainedValue() }
}

// ---- event queue (the engine wakes its presenter thread with SDL_PushEvent) ----------------------

private let eventSize = 56 // SDL_Event is a 56-byte union
private let queueMax = 1024
private let queue = UnsafeMutableRawPointer.allocate(byteCount: eventSize * queueMax, alignment: 8)
private var queueHead = 0
private var queueLen = 0
private let queueLock = Mutex()
private let queueCond = Condition()
private var nextUserEvent: UInt32 = 0x8000 // SDL_USEREVENT

// ---- the latest frame -----------------------------------------------------------------------------

private let frameLock = Mutex()
private let frameCond = Condition()
private var shown: Texture? // the texture last presented (its pixels stay until the next update)
private var frameW = 0
private var frameH = 0
private var frameSeq: UInt64 = 0 // bumped when the screen changed
private var changeNs: UInt64 = 0 // when it last changed
private var presents: UInt64 = 0
private var lastHash: UInt64 = 0
private var wantUntilNs: UInt64 = 0 // a client asked within the last 2 s ...
// Wakes a presenter that is pacing slowly because nobody watched, as soon as a client asks again.
private let watchCond = Condition()
private var wantEdge = 1280 // ... for frames this size
private var nextTick: UInt64 = 0
// The scaled copy of the newest frame, and one JPEG of it shared by every client.
private var small: UnsafeMutablePointer<UInt8>?
private var smallCap = 0
private var smallW = 0
private var smallH = 0
private var smallEdge = 0
private var smallSeq: UInt64 = 0
private var jpeg: [UInt8] = []
private var jpegSeq: UInt64 = 0
private var jpegQuality = 0
private var jpegEdge = 0

private let errorText: UnsafeMutablePointer<CChar> = {
	let p = UnsafeMutablePointer<CChar>.allocate(capacity: 256)
	p.initialize(repeating: 0, count: 256)
	return p
}()
private let videoDriver = strdup("cocoa")!
private let rendererName = strdup("metal")!

private func idleMsLocked() -> UInt64 { changeNs > 0 ? (nowNs() - changeNs) / 1_000_000 : 0 }

/// FNV-1a over a sparse sample: cheap change detection so a still screen is not re-sent.
private func sampleHash(_ p: UnsafePointer<UInt8>, _ len: Int) -> UInt64 {
	var h: UInt64 = 1_469_598_103_934_665_603
	let step = len / 8192 + 1
	var i = 0
	while i < len {
		h = (h ^ UInt64(p[i])) &* 1_099_511_628_211
		i += step
	}
	return h
}

/// Scale the presented texture to `edge` (longest side) into `small`. Called with frameLock held.
private func scaleLocked(_ edge: Int) {
	guard let t = shown else { return }
	let longest = max(t.w, t.h)
	let f = edge > 0 && longest > edge ? Double(edge) / Double(longest) : 1.0
	let ow = max(1, Int(Double(t.w) * f + 0.5))
	let oh = max(1, Int(Double(t.h) * f + 0.5))
	let need = ow * oh * 4
	if need > smallCap {
		guard let grown = realloc(small, need) else { return }
		small = grown.assumingMemoryBound(to: UInt8.self)
		smallCap = need
	}
	guard let out = small else { return }
	if f == 1.0 {
		memcpy(out, t.pixels, need)
	} else {
		var src = vImage_Buffer(data: t.pixels, height: vImagePixelCount(t.h), width: vImagePixelCount(t.w), rowBytes: t.w * 4)
		var dst = vImage_Buffer(data: out, height: vImagePixelCount(oh), width: vImagePixelCount(ow), rowBytes: ow * 4)
		if vImageScale_ARGB8888(&src, &dst, nil, vImage_Flags(kvImageDoNotTile)) != kvImageNoError { return }
	}
	smallW = ow
	smallH = oh
	smallEdge = edge
	smallSeq = frameSeq
}

// ---- JPEG encoding --------------------------------------------------------------------------------

/// SDL names formats by packed value; on little-endian ARGB8888 is B,G,R,A in memory.
private func bitmapInfo(_ format: UInt32) -> CGBitmapInfo {
	switch format {
	case 0x1676_2004, 0x1676_1804: // ABGR8888 / XBGR8888: R,G,B,A in memory
		return CGBitmapInfo(rawValue: CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.noneSkipLast.rawValue)
	default: // ARGB8888 / XRGB8888 and anything else: B,G,R,A in memory
		return CGBitmapInfo(rawValue: CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.noneSkipFirst.rawValue)
	}
}

/// JPEG of the newest frame at `edge`, scaling first when the scaled copy is older or another size.
private func encodeLocked(_ edge: Int, _ quality: Int) {
	guard let t = shown else { return }
	if smallSeq != frameSeq || smallEdge != edge || small == nil { scaleLocked(edge) }
	guard let pixels = small, smallSeq == frameSeq else { return }
	if !jpeg.isEmpty && jpegSeq == smallSeq && jpegQuality == quality && jpegEdge == smallEdge { return }
	guard
		let space = CGColorSpace(name: CGColorSpace.sRGB),
		let provider = CGDataProvider(dataInfo: nil, data: pixels, size: smallW * smallH * 4, releaseData: { _, _, _ in }),
		let image = CGImage(width: smallW, height: smallH, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: smallW * 4, space: space, bitmapInfo: bitmapInfo(t.format), provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent),
		let data = CFDataCreateMutable(nil, 0),
		let dest = CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil)
	else { return }
	let props = [kCGImageDestinationLossyCompressionQuality: Double(quality) / 100.0] as CFDictionary
	CGImageDestinationAddImage(dest, image, props)
	guard CGImageDestinationFinalize(dest), let bytes = CFDataGetBytePtr(data) else { return }
	jpeg = Array(UnsafeBufferPointer(start: bytes, count: CFDataGetLength(data)))
	jpegSeq = smallSeq
	jpegQuality = quality
	jpegEdge = smallEdge
}

// ---- frame server ---------------------------------------------------------------------------------

private func writeAll(_ fd: Int32, _ bytes: [UInt8]) -> Bool {
	bytes.withUnsafeBytes { buf in
		var p = buf.baseAddress!
		var left = buf.count
		while left > 0 {
			let n = write(fd, p, left)
			if n < 0 && errno == EINTR { continue }
			if n <= 0 { return false }
			p += n
			left -= n
		}
		return true
	}
}

private func writeAll(_ fd: Int32, _ text: String) -> Bool { writeAll(fd, Array(text.utf8)) }

/// One request line: false ends the connection.
private func answer(_ fd: Int32, _ line: String) -> Bool {
	let words = line.split(separator: " ")
	if words.first == "frame", words.count >= 2, let after = UInt64(words[1]) {
		var edge = words.count > 2 ? Int(words[2]) ?? 1280 : 1280
		var quality = words.count > 3 ? Int(words[3]) ?? 70 : 70
		if quality < 1 || quality > 100 { quality = 70 }
		if edge < 0 || edge > 8192 { edge = 1280 }
		frameLock.lock()
		wantUntilNs = nowNs() + 2_000_000_000
		watchCond.broadcast()
		wantEdge = edge
		let deadline = nowNs() + 1_500_000_000
		while frameSeq <= after {
			let t = nowNs()
			if t >= deadline { break }
			frameCond.wait(frameLock, ns: deadline - t)
		}
		if frameSeq > after { encodeLocked(edge, quality) }
		if frameSeq <= after || jpeg.isEmpty || jpegSeq != frameSeq {
			let head = "SAME \(frameSeq) \(idleMsLocked())\n"
			frameLock.unlock()
			return writeAll(fd, head)
		}
		// Copied out under the lock so a concurrent encode cannot replace the bytes mid-write.
		let head = "OK \(jpegSeq) \(smallW) \(smallH) \(jpeg.count) \(idleMsLocked())\n"
		let body = jpeg
		frameLock.unlock()
		return writeAll(fd, head) && writeAll(fd, body)
	}
	if line.hasPrefix("stats") {
		frameLock.lock()
		let head = "STATS \(frameSeq) \(frameW) \(frameH) \(presents) \(idleMsLocked())\n"
		frameLock.unlock()
		return writeAll(fd, head)
	}
	return writeAll(fd, "ERR unknown\n")
}

private func serveClient(_ fd: Int32) {
	var line: [UInt8] = []
	var chunk = [UInt8](repeating: 0, count: 256)
	loop: while true {
		let n = read(fd, &chunk, chunk.count)
		if n <= 0 { break }
		line.append(contentsOf: chunk[0 ..< n])
		while let nl = line.firstIndex(of: 0x0A) {
			let text = String(decoding: line[0 ..< nl], as: UTF8.self)
			line.removeSubrange(0 ... nl)
			if !answer(fd, text) { break loop }
		}
		if line.count >= 255 { break }
	}
	close(fd)
}

private func serve(_ srv: Int32) {
	while true {
		let fd = accept(srv, nil, nil)
		if fd < 0 {
			if errno == EINTR { continue }
			break
		}
		// A reader that goes away mid-write must not take the whole app down with SIGPIPE.
		var one: Int32 = 1
		setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, socklen_t(MemoryLayout<Int32>.size))
		if !spawn({ serveClient(fd) }) { close(fd) }
	}
}

/// A detached thread running `body` (the engine's own threads are pthreads too).
private func spawn(_ body: @escaping () -> Void) -> Bool {
	let box = Unmanaged.passRetained(Box(body)).toOpaque()
	var t: pthread_t?
	let ok = pthread_create(&t, nil, { arg in
		let box = Unmanaged<Box>.fromOpaque(arg).takeRetainedValue()
		box.body()
		return nil
	}, box) == 0
	if ok, let t { pthread_detach(t) } else { Unmanaged<Box>.fromOpaque(box).release() }
	return ok
}

private final class Box {
	let body: () -> Void
	init(_ body: @escaping () -> Void) { self.body = body }
}

private var serverStarted = false
private let serverLock = Mutex()

private func startServer() {
	serverLock.lock()
	defer { serverLock.unlock() }
	if serverStarted { return }
	serverStarted = true
	// apksim sets DROIDSIM_INSTANCE_DIR for its engine; the socket lives beside its control.sock.
	guard let dirC = getenv("DROIDSIM_INSTANCE_DIR") else { return }
	let dir = String(cString: dirC)
	let path = "\(dir)/frames.sock"
	var addr = sockaddr_un()
	addr.sun_family = sa_family_t(AF_UNIX)
	let capacity = MemoryLayout.size(ofValue: addr.sun_path)
	// A socket path holds 104 bytes on macOS; pine's devices folders are deeper. As apksim does for
	// control.sock: the socket goes in a short folder in /tmp, and frames.sock links to it.
	var bound = path
	if path.utf8.count >= capacity {
		// Pine makes that folder (PINE_FRAMES_DIR) and checks it: the engine's getuid() is an Android app's
		// uid, not the owner's. Used only as a real, private folder of the instance folder's owner (whom
		// the kernel names), since anyone can make a name in /tmp first.
		guard let tmpC = getenv("PINE_FRAMES_DIR") else { return }
		let tmp = String(cString: tmpC)
		if tmp.utf8.count > 48 { return }
		var own = stat()
		var st = stat()
		if stat(dir, &own) != 0 { return }
		if lstat(tmp, &st) != 0 || (st.st_mode & S_IFMT) != S_IFDIR || st.st_uid != own.st_uid || (st.st_mode & 0o077) != 0 { return }
		var h: UInt64 = 1_469_598_103_934_665_603 // FNV-1a of the instance folder: one socket per instance
		for c in path.utf8 { h = (h ^ UInt64(c)) &* 1_099_511_628_211 }
		let hex = String(h, radix: 16)
		bound = "\(tmp)/\(String(repeating: "0", count: 16 - hex.count))\(hex).sock"
	}
	if bound.utf8.count >= capacity { return }
	withUnsafeMutableBytes(of: &addr.sun_path) { raw in
		let bytes = Array(bound.utf8)
		raw.copyBytes(from: bytes)
		raw[bytes.count] = 0
	}
	unlink(bound)
	let srv = socket(AF_UNIX, SOCK_STREAM, 0)
	if srv < 0 { return }
	let bindResult = withUnsafePointer(to: &addr) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(srv, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }
	if bindResult != 0 || listen(srv, 16) != 0 {
		close(srv)
		return
	}
	chmod(bound, 0o600)
	if bound != path {
		unlink(path)
		if symlink(bound, path) != 0 {
			close(srv)
			unlink(bound)
			return
		}
	}
	_ = spawn { serve(srv) }
}

// ---- the SDL2 functions the engine uses -------------------------------------------------------------

@_cdecl("SDL_Init") public func SDL_Init(_: UInt32) -> Int32 {
	startServer()
	return 0
}

@_cdecl("SDL_GetError") public func SDL_GetError() -> UnsafePointer<CChar> { UnsafePointer(errorText) }
@_cdecl("SDL_SetHint") public func SDL_SetHint(_: UnsafePointer<CChar>?, _: UnsafePointer<CChar>?) -> Int32 { 1 }
@_cdecl("SDL_GetCurrentVideoDriver") public func SDL_GetCurrentVideoDriver() -> UnsafePointer<CChar> { UnsafePointer(videoDriver) }
@_cdecl("SDL_free") public func SDL_free(_ p: UnsafeMutableRawPointer?) { free(p) }

// A huge "screen" so the engine picks window scale 1: frames arrive at the display's full size.
@_cdecl("SDL_GetDesktopDisplayMode") public func SDL_GetDesktopDisplayMode(_: Int32, _ mode: UnsafeMutableRawPointer?) -> Int32 {
	if let mode { // { Uint32 format; int w, h, refresh_rate; void *driverdata; }
		mode.storeBytes(of: UInt32(0x1636_2004), toByteOffset: 0, as: UInt32.self)
		mode.storeBytes(of: Int32(7680), toByteOffset: 4, as: Int32.self)
		mode.storeBytes(of: Int32(4320), toByteOffset: 8, as: Int32.self)
		mode.storeBytes(of: Int32(60), toByteOffset: 12, as: Int32.self)
		mode.storeBytes(of: nil, toByteOffset: 16, as: UnsafeMutableRawPointer?.self)
	}
	return 0
}

@_cdecl("SDL_GetDisplayUsableBounds") public func SDL_GetDisplayUsableBounds(_: Int32, _ rect: UnsafeMutableRawPointer?) -> Int32 {
	if let rect { // { int x, y, w, h; }
		for (i, v) in [Int32(0), 0, 7680, 4320].enumerated() { rect.storeBytes(of: v, toByteOffset: i * 4, as: Int32.self) }
	}
	return 0
}

@_cdecl("SDL_CreateWindow") public func SDL_CreateWindow(_: UnsafePointer<CChar>?, _: Int32, _: Int32, _ w: Int32, _ h: Int32, _: UInt32) -> UnsafeMutableRawPointer? {
	startServer()
	return Unmanaged.passRetained(Window(w: w, h: h)).toOpaque()
}

@_cdecl("SDL_SetWindowTitle") public func SDL_SetWindowTitle(_: UnsafeMutableRawPointer?, _: UnsafePointer<CChar>?) {}
@_cdecl("SDL_SetWindowSize") public func SDL_SetWindowSize(_ w: UnsafeMutableRawPointer?, _ width: Int32, _ height: Int32) {
	guard let win = object(w, Window.self) else { return }
	win.w = width
	win.h = height
}

@_cdecl("SDL_ShowWindow") public func SDL_ShowWindow(_: UnsafeMutableRawPointer?) {}
@_cdecl("SDL_HideWindow") public func SDL_HideWindow(_: UnsafeMutableRawPointer?) {}
@_cdecl("SDL_RaiseWindow") public func SDL_RaiseWindow(_: UnsafeMutableRawPointer?) {}
@_cdecl("SDL_GetWindowID") public func SDL_GetWindowID(_: UnsafeMutableRawPointer?) -> UInt32 { 1 }
@_cdecl("SDL_GetWindowDisplayIndex") public func SDL_GetWindowDisplayIndex(_: UnsafeMutableRawPointer?) -> Int32 { 0 }
@_cdecl("SDL_GetWindowWMInfo") public func SDL_GetWindowWMInfo(_: UnsafeMutableRawPointer?, _: UnsafeMutableRawPointer?) -> Int32 { 0 }
@_cdecl("SDL_GetModState") public func SDL_GetModState() -> Int32 { 0 }
@_cdecl("SDL_StartTextInput") public func SDL_StartTextInput() {}
@_cdecl("SDL_GetClipboardText") public func SDL_GetClipboardText() -> UnsafeMutablePointer<CChar>? { strdup("") }
@_cdecl("SDL_SetClipboardText") public func SDL_SetClipboardText(_: UnsafePointer<CChar>?) -> Int32 { 0 }
@_cdecl("SDL_EventState") public func SDL_EventState(_: UInt32, _: Int32) -> UInt8 { 1 }

@_cdecl("SDL_CreateRenderer") public func SDL_CreateRenderer(_ window: UnsafeMutableRawPointer?, _: Int32, _: UInt32) -> UnsafeMutableRawPointer? {
	Unmanaged.passRetained(Renderer(window: object(window, Window.self))).toOpaque()
}

@_cdecl("SDL_GetRendererInfo") public func SDL_GetRendererInfo(_: UnsafeMutableRawPointer?, _ info: UnsafeMutableRawPointer?) -> Int32 {
	// { const char *name; Uint32 flags, num_texture_formats, texture_formats[16]; int max_texture_width, max_texture_height; }
	guard let info else { return -1 }
	memset(info, 0, 88)
	info.storeBytes(of: UnsafePointer(rendererName), toByteOffset: 0, as: UnsafePointer<CChar>.self)
	info.storeBytes(of: UInt32(0x2 | 0x4 | 0x8), toByteOffset: 8, as: UInt32.self) // accelerated, present vsync, target texture
	info.storeBytes(of: UInt32(2), toByteOffset: 12, as: UInt32.self)
	info.storeBytes(of: UInt32(0x1636_2004), toByteOffset: 16, as: UInt32.self) // ARGB8888
	info.storeBytes(of: UInt32(0x1676_2004), toByteOffset: 20, as: UInt32.self) // ABGR8888
	info.storeBytes(of: Int32(16384), toByteOffset: 80, as: Int32.self)
	info.storeBytes(of: Int32(16384), toByteOffset: 84, as: Int32.self)
	return 0
}

@_cdecl("SDL_GetRendererOutputSize") public func SDL_GetRendererOutputSize(_ renderer: UnsafeMutableRawPointer?, _ w: UnsafeMutablePointer<Int32>?, _ h: UnsafeMutablePointer<Int32>?) -> Int32 {
	let win = object(renderer, Renderer.self)?.window
	w?.pointee = win?.w ?? 0
	h?.pointee = win?.h ?? 0
	return 0
}

@_cdecl("SDL_RenderSetLogicalSize") public func SDL_RenderSetLogicalSize(_: UnsafeMutableRawPointer?, _: Int32, _: Int32) -> Int32 { 0 }
@_cdecl("SDL_SetRenderDrawColor") public func SDL_SetRenderDrawColor(_: UnsafeMutableRawPointer?, _: UInt8, _: UInt8, _: UInt8, _: UInt8) -> Int32 { 0 }
@_cdecl("SDL_RenderClear") public func SDL_RenderClear(_: UnsafeMutableRawPointer?) -> Int32 { 0 }

@_cdecl("SDL_CreateTexture") public func SDL_CreateTexture(_: UnsafeMutableRawPointer?, _ format: UInt32, _: Int32, _ w: Int32, _ h: Int32) -> UnsafeMutableRawPointer? {
	guard w > 0, h > 0, w <= 16384, h <= 16384 else {
		_ = "bad texture size".withCString { strlcpy(errorText, $0, 256) }
		return nil
	}
	guard let t = Texture(format: format, w: Int(w), h: Int(h)) else { return nil }
	return Unmanaged.passRetained(t).toOpaque()
}

@_cdecl("SDL_DestroyTexture") public func SDL_DestroyTexture(_ texture: UnsafeMutableRawPointer?) {
	guard let texture else { return }
	let t = Unmanaged<Texture>.fromOpaque(texture)
	frameLock.lock()
	if shown === t.takeUnretainedValue() { shown = nil }
	frameLock.unlock()
	t.release()
}

@_cdecl("SDL_UpdateTexture") public func SDL_UpdateTexture(_ texture: UnsafeMutableRawPointer?, _ rect: UnsafeRawPointer?, _ pixels: UnsafeRawPointer?, _ pitch: Int32) -> Int32 {
	guard let t = object(texture, Texture.self), let pixels else { return -1 }
	let x = rect.map { Int($0.load(fromByteOffset: 0, as: Int32.self)) } ?? 0
	let y = rect.map { Int($0.load(fromByteOffset: 4, as: Int32.self)) } ?? 0
	let w = rect.map { Int($0.load(fromByteOffset: 8, as: Int32.self)) } ?? t.w
	let h = rect.map { Int($0.load(fromByteOffset: 12, as: Int32.self)) } ?? t.h
	if x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > t.w || y + h > t.h { return -1 }
	// A client may be scaling this texture right now (it is the one shown): hold the lock so a frame is never torn.
	let locked = t === shown
	if locked { frameLock.lock() }
	for row in 0 ..< h {
		memcpy(t.pixels + ((y + row) * t.w + x) * 4, pixels + row * Int(pitch), w * 4)
	}
	if locked { frameLock.unlock() }
	return 0
}

@_cdecl("SDL_RenderCopy") public func SDL_RenderCopy(_ renderer: UnsafeMutableRawPointer?, _ texture: UnsafeMutableRawPointer?, _: UnsafeRawPointer?, _: UnsafeRawPointer?) -> Int32 {
	object(renderer, Renderer.self)?.current = object(texture, Texture.self)
	return 0
}

/// Publish the texture that was just drawn, then pace like a 60 Hz vsync (the engine may use presents
/// as its vsync source).
@_cdecl("SDL_RenderPresent") public func SDL_RenderPresent(_ renderer: UnsafeMutableRawPointer?) {
	if let t = object(renderer, Renderer.self)?.current {
		let h = sampleHash(t.pixels, t.w * t.h * 4)
		frameLock.lock()
		presents += 1
		if h != lastHash || t !== shown || t.w != frameW || t.h != frameH {
			shown = t
			frameW = t.w
			frameH = t.h
			frameSeq += 1
			changeNs = nowNs()
			lastHash = h
			// Somebody is watching: scale now, while these pixels are certainly this frame.
			if nowNs() < wantUntilNs { scaleLocked(wantEdge) }
			frameCond.broadcast()
		}
		frameLock.unlock()
	}
	// The engine takes its vsync from these presents, so pacing them paces the app's rendering.
	// Watched: 60 Hz. Nobody watching (off screen, tab hidden): idleHz, so an animating or scrolling
	// app draws a few frames a second instead of sixty; a client's request wakes it at once.
	let idlePeriod = 1_000_000_000 / idleHz
	let period: UInt64 = 16_666_667
	frameLock.lock()
	var now = nowNs()
	let watched = now < wantUntilNs
	let step = watched ? period : idlePeriod
	if nextTick == 0 || now > nextTick + step { nextTick = now }
	nextTick += step
	while nextTick > now {
		watchCond.wait(frameLock, ns: nextTick - now)
		now = nowNs()
		// Someone started watching while we idled: present at the 60 Hz grid from now on.
		if !watched && now < wantUntilNs {
			nextTick = now
			break
		}
	}
	frameLock.unlock()
}

@_cdecl("SDL_RegisterEvents") public func SDL_RegisterEvents(_ n: Int32) -> UInt32 {
	queueLock.lock()
	let base = nextUserEvent
	nextUserEvent += UInt32(max(n, 0))
	queueLock.unlock()
	return base
}

@_cdecl("SDL_PushEvent") public func SDL_PushEvent(_ ev: UnsafeRawPointer?) -> Int32 {
	guard let ev else { return -1 }
	queueLock.lock()
	defer { queueLock.unlock() }
	if queueLen == queueMax { return 0 }
	(queue + ((queueHead + queueLen) % queueMax) * eventSize).copyMemory(from: ev, byteCount: eventSize)
	queueLen += 1
	queueCond.signal()
	return 1
}

/// Takes the oldest event into `ev`. Called with queueLock held and the queue not empty.
private func popLocked(_ ev: UnsafeMutableRawPointer?) {
	ev?.copyMemory(from: queue + queueHead * eventSize, byteCount: eventSize)
	queueHead = (queueHead + 1) % queueMax
	queueLen -= 1
}

@_cdecl("SDL_PollEvent") public func SDL_PollEvent(_ ev: UnsafeMutableRawPointer?) -> Int32 {
	queueLock.lock()
	defer { queueLock.unlock() }
	if queueLen == 0 { return 0 }
	if ev != nil { popLocked(ev) }
	return 1
}

@_cdecl("SDL_WaitEvent") public func SDL_WaitEvent(_ ev: UnsafeMutableRawPointer?) -> Int32 {
	queueLock.lock()
	defer { queueLock.unlock() }
	while queueLen == 0 { queueCond.wait(queueLock) }
	if ev != nil { popLocked(ev) }
	return 1
}
