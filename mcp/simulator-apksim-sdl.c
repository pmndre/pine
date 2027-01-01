// A stand-in for SDL2 that apksim's engine loads through DROIDSIM_SDL2_LIB (the engine is signed
// with disable-library-validation and reads that variable for exactly this: which SDL2 to use).
//
// Why: headless apksim only offers frames through its Java control socket as full-size PNGs
// (~60-90 ms each, one request at a time). In window mode the engine's presenter hands every
// composited frame to SDL_UpdateTexture at vsync rate instead. This library implements the 36
// SDL functions the engine calls, shows no window, keeps the latest frame, and serves it on a
// Unix socket <instance>/frames.sock as a downscaled JPEG (ImageIO), only when it changed:
//
//   client: "frame <after-seq> <max-edge> <quality 1-100>\n"
//   server: "OK <seq> <width> <height> <bytes> <idle-ms>\n<jpeg>"  (waits up to 1.5 s for seq > after-seq)
//        or "SAME <seq> <idle-ms>\n"                              (nothing new in that time)
//   client: "stats\n"  ->  "STATS <seq> <width> <height> <presents> <idle-ms>\n"
// idle-ms: how long the screen has not changed.
//
// Virtualized: an instance nobody watched for 2 s presents at IDLE_HZ (4 a second), which
// slows the app's own rendering (its vsync comes from here); a request brings it back to 60 Hz at once.
// Cheap with many instances: a present that changes nothing costs a sparse hash; a changed one is
// scaled straight from the texture to the size a client asked for in the last 2 s (vImage, SIMD),
// with no full-size copy; nobody watching, it only marks the change. JPEGs are made on request.
//
// macOS only (CoreGraphics/ImageIO/Accelerate). Built by mcp/simulator-apksim.ts on first use with cc.
#include <Accelerate/Accelerate.h>
#include <ApplicationServices/ApplicationServices.h>
#include <ImageIO/ImageIO.h>
#include <errno.h>
#include <pthread.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <time.h>
#include <unistd.h>

/** Frames a second of an instance nobody watches (see "Virtualized" above). */
#define IDLE_HZ 4

typedef uint8_t Uint8;
typedef uint32_t Uint32;
typedef int32_t Sint32;
typedef int SDL_bool;

typedef struct { int x, y, w, h; } SDL_Rect;
typedef struct { Uint32 format; int w, h, refresh_rate; void *driverdata; } SDL_DisplayMode;
typedef struct {
	const char *name;
	Uint32 flags;
	Uint32 num_texture_formats;
	Uint32 texture_formats[16];
	int max_texture_width;
	int max_texture_height;
} SDL_RendererInfo;
typedef union { Uint32 type; Uint8 padding[56]; } SDL_Event;

typedef struct Texture {
	Uint32 format;
	int w, h;
	uint8_t *pixels; // w*h*4, the engine's bytes as they came
} Texture;

typedef struct { int w, h; } Window;
typedef struct { Window *window; Texture *current; int logical_w, logical_h; } Renderer;

// ---- event queue (the engine wakes its presenter thread with SDL_PushEvent) ----------------------
#define QMAX 1024
static SDL_Event queue[QMAX];
static int qhead, qlen;
static pthread_mutex_t qlock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t qcond = PTHREAD_COND_INITIALIZER;
static Uint32 next_user_event = 0x8000; // SDL_USEREVENT

// ---- the latest frame -------------------------------------------------------------------------------
static pthread_mutex_t frame_lock = PTHREAD_MUTEX_INITIALIZER;
static pthread_cond_t fcond = PTHREAD_COND_INITIALIZER;
static Texture *shown;           // the texture last presented (its pixels stay until the next update)
static int frame_w, frame_h;
static uint64_t frame_seq;       // bumped when the screen changed
static uint64_t change_ns;       // when it last changed
static uint64_t presents;
static uint64_t last_hash;
static uint64_t want_until_ns;   // a client asked within the last 2 s ...
// Wakes a presenter that is pacing slowly because nobody watched, as soon as a client asks again.
static pthread_cond_t watch_cond = PTHREAD_COND_INITIALIZER;
static int want_edge = 1280;     // ... for frames this size
// The scaled copy of the newest frame, and one JPEG of it shared by every client.
static uint8_t *small;
static size_t small_cap;
static int small_w, small_h, small_edge;
static uint64_t small_seq;
static uint8_t *jpeg;
static size_t jpeg_len;
static uint64_t jpeg_seq;
static int jpeg_quality, jpeg_edge;

static char error_text[256] = "";
static const char *video_driver = "cocoa";

static uint64_t now_ns(void) {
	struct timespec ts;
	clock_gettime(CLOCK_MONOTONIC, &ts);
	return (uint64_t)ts.tv_sec * 1000000000ull + (uint64_t)ts.tv_nsec;
}

static unsigned long long idle_ms_locked(void) {
	return change_ns ? (unsigned long long)((now_ns() - change_ns) / 1000000ull) : 0;
}

// FNV-1a over a sparse sample: cheap change detection so a still screen is not re-sent.
static uint64_t sample_hash(const uint8_t *p, size_t len) {
	uint64_t h = 1469598103934665603ull;
	size_t step = len / 8192 + 1;
	for (size_t i = 0; i < len; i += step) { h ^= p[i]; h *= 1099511628211ull; }
	return h;
}

// Scale the presented texture to `edge` (longest side) into `small`. Called with frame_lock held.
static void scale_locked(int edge) {
	if (!shown || !shown->pixels) return;
	int w = shown->w, h = shown->h;
	int longest = w > h ? w : h;
	double f = edge > 0 && longest > edge ? (double)edge / longest : 1.0;
	int ow = (int)(w * f + 0.5), oh = (int)(h * f + 0.5);
	if (ow < 1) ow = 1;
	if (oh < 1) oh = 1;
	size_t need = (size_t)ow * oh * 4;
	if (need > small_cap) {
		uint8_t *grown = realloc(small, need);
		if (!grown) return;
		small = grown;
		small_cap = need;
	}
	vImage_Buffer src = {shown->pixels, (vImagePixelCount)h, (vImagePixelCount)w, (size_t)w * 4};
	vImage_Buffer dst = {small, (vImagePixelCount)oh, (vImagePixelCount)ow, (size_t)ow * 4};
	if (f == 1.0) memcpy(small, shown->pixels, need);
	else if (vImageScale_ARGB8888(&src, &dst, NULL, kvImageDoNotTile) != kvImageNoError) return;
	small_w = ow;
	small_h = oh;
	small_edge = edge;
	small_seq = frame_seq;
}

// ---- JPEG encoding --------------------------------------------------------------------------------
static CGBitmapInfo bitmap_info(Uint32 format) {
	// SDL names formats by packed value; on little-endian ARGB8888 is B,G,R,A in memory.
	switch (format) {
	case 0x16762004: // ABGR8888: R,G,B,A in memory
	case 0x16761804: // XBGR8888
		return kCGBitmapByteOrder32Big | kCGImageAlphaNoneSkipLast;
	default: // ARGB8888 / XRGB8888 and anything else: B,G,R,A in memory
		return kCGBitmapByteOrder32Little | kCGImageAlphaNoneSkipFirst;
	}
}

// JPEG of the newest frame at `edge`, scaling first when the scaled copy is older or another size.
static void encode_locked(int edge, int quality) {
	if (!shown) return;
	if (small_seq != frame_seq || small_edge != edge || !small) scale_locked(edge);
	if (!small || small_seq != frame_seq) return;
	if (jpeg && jpeg_seq == small_seq && jpeg_quality == quality && jpeg_edge == small_edge) return;
	CGColorSpaceRef cs = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
	CGDataProviderRef dp = CGDataProviderCreateWithData(NULL, small, (size_t)small_w * small_h * 4, NULL);
	CGImageRef img = CGImageCreate(small_w, small_h, 8, 32, (size_t)small_w * 4, cs, bitmap_info(shown->format), dp, NULL, false, kCGRenderingIntentDefault);
	CFMutableDataRef data = CFDataCreateMutable(NULL, 0);
	CGImageDestinationRef dst = CGImageDestinationCreateWithData(data, CFSTR("public.jpeg"), 1, NULL);
	float q = (float)quality / 100.0f;
	CFNumberRef qn = CFNumberCreate(NULL, kCFNumberFloatType, &q);
	const void *keys[] = {kCGImageDestinationLossyCompressionQuality};
	const void *vals[] = {qn};
	CFDictionaryRef props = CFDictionaryCreate(NULL, keys, vals, 1, &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
	CGImageDestinationAddImage(dst, img, props);
	if (CGImageDestinationFinalize(dst)) {
		size_t len = (size_t)CFDataGetLength(data);
		uint8_t *copy = realloc(jpeg, len);
		if (copy) {
			memcpy(copy, CFDataGetBytePtr(data), len);
			jpeg = copy;
			jpeg_len = len;
			jpeg_seq = small_seq;
			jpeg_quality = quality;
			jpeg_edge = small_edge;
		}
	}
	CFRelease(props);
	CFRelease(qn);
	CFRelease(dst);
	CFRelease(data);
	CGImageRelease(img);
	CGDataProviderRelease(dp);
	CGColorSpaceRelease(cs);
}

// ---- frame server -----------------------------------------------------------------------------------
static int write_all(int fd, const void *buf, size_t len) {
	const uint8_t *p = buf;
	while (len) {
		ssize_t n = write(fd, p, len);
		if (n < 0 && errno == EINTR) continue;
		if (n <= 0) return -1;
		p += n;
		len -= (size_t)n;
	}
	return 0;
}

static void *client_thread(void *arg) {
	int fd = (int)(intptr_t)arg;
	char line[256];
	size_t used = 0;
	for (;;) {
		ssize_t n = read(fd, line + used, sizeof line - 1 - used);
		if (n <= 0) break;
		used += (size_t)n;
		line[used] = 0;
		char *nl;
		while ((nl = strchr(line, '\n'))) {
			*nl = 0;
			unsigned long long after = 0;
			int edge = 1280, quality = 70;
			char head[160];
			int hl;
			if (sscanf(line, "frame %llu %d %d", &after, &edge, &quality) >= 1) {
				if (quality < 1 || quality > 100) quality = 70;
				if (edge < 0 || edge > 8192) edge = 1280;
				pthread_mutex_lock(&frame_lock);
				want_until_ns = now_ns() + 2000000000ull;
				pthread_cond_broadcast(&watch_cond);
				want_edge = edge;
				uint64_t deadline = now_ns() + 1500000000ull;
				while (frame_seq <= after) {
					uint64_t t = now_ns();
					if (t >= deadline) break;
					struct timespec ts;
					clock_gettime(CLOCK_REALTIME, &ts);
					uint64_t wake = (uint64_t)ts.tv_sec * 1000000000ull + ts.tv_nsec + (deadline - t);
					ts.tv_sec = (time_t)(wake / 1000000000ull);
					ts.tv_nsec = (long)(wake % 1000000000ull);
					pthread_cond_timedwait(&fcond, &frame_lock, &ts);
				}
				if (frame_seq > after) encode_locked(edge, quality);
				if (frame_seq <= after || !jpeg || jpeg_seq != frame_seq) {
					hl = snprintf(head, sizeof head, "SAME %llu %llu\n", (unsigned long long)frame_seq, idle_ms_locked());
					pthread_mutex_unlock(&frame_lock);
					if (write_all(fd, head, (size_t)hl)) goto done;
				} else {
					hl = snprintf(head, sizeof head, "OK %llu %d %d %zu %llu\n", (unsigned long long)jpeg_seq, small_w, small_h, jpeg_len, idle_ms_locked());
					// Copy out under the lock so a concurrent encode cannot free the bytes mid-write.
					uint8_t *copy = malloc(jpeg_len);
					size_t len = jpeg_len;
					if (copy) memcpy(copy, jpeg, len);
					pthread_mutex_unlock(&frame_lock);
					if (!copy) goto done;
					int bad = write_all(fd, head, (size_t)hl) || write_all(fd, copy, len);
					free(copy);
					if (bad) goto done;
				}
			} else if (strncmp(line, "stats", 5) == 0) {
				pthread_mutex_lock(&frame_lock);
				hl = snprintf(head, sizeof head, "STATS %llu %d %d %llu %llu\n", (unsigned long long)frame_seq, frame_w, frame_h, (unsigned long long)presents, idle_ms_locked());
				pthread_mutex_unlock(&frame_lock);
				if (write_all(fd, head, (size_t)hl)) goto done;
			} else {
				if (write_all(fd, "ERR unknown\n", 12)) goto done;
			}
			size_t rest = used - (size_t)(nl + 1 - line);
			memmove(line, nl + 1, rest);
			used = rest;
			line[used] = 0;
		}
		if (used >= sizeof line - 1) break;
	}
done:
	close(fd);
	return NULL;
}

static void *server_thread(void *arg) {
	int srv = (int)(intptr_t)arg;
	for (;;) {
		int fd = accept(srv, NULL, NULL);
		if (fd < 0) {
			if (errno == EINTR) continue;
			break;
		}
		// A reader that goes away mid-write must not take the whole app down with SIGPIPE.
		int one = 1;
		setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &one, sizeof one);
		pthread_t t;
		if (pthread_create(&t, NULL, client_thread, (void *)(intptr_t)fd) == 0) pthread_detach(t);
		else close(fd);
	}
	return NULL;
}

static void start_server(void) {
	static atomic_int started;
	if (atomic_exchange(&started, 1)) return;
	// apksim sets DROIDSIM_INSTANCE_DIR for its engine; the socket lives beside its control.sock.
	char path[1024];
	const char *dir = getenv("DROIDSIM_INSTANCE_DIR");
	if (!dir) return;
	snprintf(path, sizeof path, "%s/frames.sock", dir);
	struct sockaddr_un addr = {0};
	addr.sun_family = AF_UNIX;
	// A socket path holds 104 bytes on macOS (108 on Linux); pine's devices folders are deeper. As apksim
	// does for control.sock: the socket goes in a short folder of our own in /tmp, frames.sock links to it.
	char bound[sizeof addr.sun_path];
	if (strlen(path) < sizeof addr.sun_path) {
		snprintf(bound, sizeof bound, "%s", path);
	} else {
		// Pine makes that folder (PINE_FRAMES_DIR) and checks it: the engine's getuid() is an Android app's
		// uid, not the owner's. Used only as a real, private folder of the instance folder's owner (whom
		// the kernel names), since anyone can make a name in /tmp first.
		const char *tmpdir = getenv("PINE_FRAMES_DIR");
		if (!tmpdir || strlen(tmpdir) > 48) return;
		struct stat own, st;
		if (stat(dir, &own) != 0) return;
		if (lstat(tmpdir, &st) != 0 || !S_ISDIR(st.st_mode) || st.st_uid != own.st_uid || (st.st_mode & 077) != 0) return;
		uint64_t h = 1469598103934665603ULL; // FNV-1a of the instance folder: one socket per instance
		for (const char *c = path; *c; c++) h = (h ^ (unsigned char)*c) * 1099511628211ULL;
		snprintf(bound, sizeof bound, "%s/%016llx.sock", tmpdir, (unsigned long long)h);
	}
	strcpy(addr.sun_path, bound);
	unlink(bound);
	int srv = socket(AF_UNIX, SOCK_STREAM, 0);
	if (srv < 0) return;
	if (bind(srv, (struct sockaddr *)&addr, sizeof addr) || listen(srv, 16)) { close(srv); return; }
	chmod(bound, 0600);
	if (strcmp(bound, path) != 0) {
		unlink(path);
		if (symlink(bound, path) != 0) { close(srv); unlink(bound); return; }
	}
	pthread_t t;
	if (pthread_create(&t, NULL, server_thread, (void *)(intptr_t)srv) == 0) pthread_detach(t);
}

// ---- the SDL2 functions the engine uses -----------------------------------------------------------
int SDL_Init(Uint32 flags) { (void)flags; start_server(); return 0; }
const char *SDL_GetError(void) { return error_text; }
SDL_bool SDL_SetHint(const char *name, const char *value) { (void)name; (void)value; return 1; }
const char *SDL_GetCurrentVideoDriver(void) { return video_driver; }
void SDL_free(void *p) { free(p); }

int SDL_GetDesktopDisplayMode(int index, SDL_DisplayMode *mode) {
	(void)index;
	if (mode) { mode->format = 0x16362004; mode->w = 7680; mode->h = 4320; mode->refresh_rate = 60; mode->driverdata = NULL; }
	return 0;
}
// A huge "screen" so the engine picks window scale 1: frames arrive at the display's full size.
int SDL_GetDisplayUsableBounds(int index, SDL_Rect *rect) {
	(void)index;
	if (rect) { rect->x = 0; rect->y = 0; rect->w = 7680; rect->h = 4320; }
	return 0;
}

void *SDL_CreateWindow(const char *title, int x, int y, int w, int h, Uint32 flags) {
	(void)title; (void)x; (void)y; (void)flags;
	start_server();
	Window *win = calloc(1, sizeof *win);
	if (win) { win->w = w; win->h = h; }
	return win;
}
void SDL_SetWindowTitle(void *w, const char *t) { (void)w; (void)t; }
void SDL_SetWindowSize(void *w, int width, int height) { Window *win = w; if (win) { win->w = width; win->h = height; } }
void SDL_ShowWindow(void *w) { (void)w; }
void SDL_HideWindow(void *w) { (void)w; }
void SDL_RaiseWindow(void *w) { (void)w; }
Uint32 SDL_GetWindowID(void *w) { (void)w; return 1; }
int SDL_GetWindowDisplayIndex(void *w) { (void)w; return 0; }
SDL_bool SDL_GetWindowWMInfo(void *w, void *info) { (void)w; (void)info; return 0; }
int SDL_GetModState(void) { return 0; }
void SDL_StartTextInput(void) {}
char *SDL_GetClipboardText(void) { return strdup(""); }
int SDL_SetClipboardText(const char *t) { (void)t; return 0; }
Uint8 SDL_EventState(Uint32 type, int state) { (void)type; (void)state; return 1; }

void *SDL_CreateRenderer(void *window, int index, Uint32 flags) {
	(void)index; (void)flags;
	Renderer *r = calloc(1, sizeof *r);
	if (r) r->window = window;
	return r;
}
int SDL_GetRendererInfo(void *renderer, SDL_RendererInfo *info) {
	(void)renderer;
	if (!info) return -1;
	memset(info, 0, sizeof *info);
	info->name = "metal";
	info->flags = 0x2 | 0x4 | 0x8; // accelerated, present vsync, target texture
	info->num_texture_formats = 2;
	info->texture_formats[0] = 0x16362004; // ARGB8888
	info->texture_formats[1] = 0x16762004; // ABGR8888
	info->max_texture_width = 16384;
	info->max_texture_height = 16384;
	return 0;
}
int SDL_GetRendererOutputSize(void *renderer, int *w, int *h) {
	Renderer *r = renderer;
	if (w) *w = r && r->window ? r->window->w : 0;
	if (h) *h = r && r->window ? r->window->h : 0;
	return 0;
}
int SDL_RenderSetLogicalSize(void *renderer, int w, int h) { Renderer *r = renderer; if (r) { r->logical_w = w; r->logical_h = h; } return 0; }
int SDL_SetRenderDrawColor(void *r, Uint8 a, Uint8 b, Uint8 c, Uint8 d) { (void)r; (void)a; (void)b; (void)c; (void)d; return 0; }
int SDL_RenderClear(void *r) { (void)r; return 0; }

void *SDL_CreateTexture(void *renderer, Uint32 format, int access, int w, int h) {
	(void)renderer; (void)access;
	if (w <= 0 || h <= 0 || w > 16384 || h > 16384) { snprintf(error_text, sizeof error_text, "bad texture size"); return NULL; }
	Texture *t = calloc(1, sizeof *t);
	if (!t) return NULL;
	t->format = format;
	t->w = w;
	t->h = h;
	t->pixels = calloc((size_t)w * h, 4);
	if (!t->pixels) { free(t); return NULL; }
	return t;
}
void SDL_DestroyTexture(void *texture) {
	Texture *t = texture;
	if (!t) return;
	pthread_mutex_lock(&frame_lock);
	if (shown == t) shown = NULL;
	pthread_mutex_unlock(&frame_lock);
	free(t->pixels);
	free(t);
}

int SDL_UpdateTexture(void *texture, const SDL_Rect *rect, const void *pixels, int pitch) {
	Texture *t = texture;
	if (!t || !pixels) return -1;
	int x = rect ? rect->x : 0, y = rect ? rect->y : 0;
	int w = rect ? rect->w : t->w, h = rect ? rect->h : t->h;
	if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > t->w || y + h > t->h) return -1;
	// A client may be scaling this texture right now (it is the one shown): hold the lock so a frame is never torn.
	int locked = t == shown;
	if (locked) pthread_mutex_lock(&frame_lock);
	for (int row = 0; row < h; row++) {
		memcpy(t->pixels + ((size_t)(y + row) * t->w + x) * 4, (const uint8_t *)pixels + (size_t)row * pitch, (size_t)w * 4);
	}
	if (locked) pthread_mutex_unlock(&frame_lock);
	return 0;
}

int SDL_RenderCopy(void *renderer, void *texture, const SDL_Rect *src, const SDL_Rect *dst) {
	(void)src; (void)dst;
	Renderer *r = renderer;
	if (r) r->current = texture;
	return 0;
}

// Publish the texture that was just drawn, then pace like a 60 Hz vsync (the engine may use
// presents as its vsync source).
void SDL_RenderPresent(void *renderer) {
	static uint64_t next_tick;
	Renderer *r = renderer;
	Texture *t = r ? r->current : NULL;
	if (t) {
		uint64_t h = sample_hash(t->pixels, (size_t)t->w * t->h * 4);
		pthread_mutex_lock(&frame_lock);
		presents++;
		if (h != last_hash || t != shown || t->w != frame_w || t->h != frame_h) {
			shown = t;
			frame_w = t->w;
			frame_h = t->h;
			frame_seq++;
			change_ns = now_ns();
			last_hash = h;
			// Somebody is watching: scale now, while these pixels are certainly this frame.
			if (now_ns() < want_until_ns) scale_locked(want_edge);
			pthread_cond_broadcast(&fcond);
		}
		pthread_mutex_unlock(&frame_lock);
	}
	// The engine takes its vsync from these presents, so pacing them paces the app's rendering.
	// Watched: 60 Hz. Nobody watching (off screen, tab hidden): IDLE_HZ, so an animating or scrolling
	// app draws a few frames a second instead of sixty; a client's request wakes it at once.
	const uint64_t idle_period = 1000000000ull / IDLE_HZ;
	const uint64_t period = 16666667ull;
	pthread_mutex_lock(&frame_lock);
	uint64_t now = now_ns();
	int watched = now < want_until_ns;
	uint64_t step = watched ? period : idle_period;
	if (next_tick == 0 || now > next_tick + step) next_tick = now;
	next_tick += step;
	while (next_tick > now) {
		uint64_t d = next_tick - now;
		struct timespec ts;
		clock_gettime(CLOCK_REALTIME, &ts);
		uint64_t wake = (uint64_t)ts.tv_sec * 1000000000ull + ts.tv_nsec + d;
		ts.tv_sec = (time_t)(wake / 1000000000ull);
		ts.tv_nsec = (long)(wake % 1000000000ull);
		pthread_cond_timedwait(&watch_cond, &frame_lock, &ts);
		now = now_ns();
		// Someone started watching while we idled: present at the 60 Hz grid from now on.
		if (!watched && now < want_until_ns) {
			next_tick = now;
			break;
		}
	}
	pthread_mutex_unlock(&frame_lock);
}

Uint32 SDL_RegisterEvents(int n) {
	pthread_mutex_lock(&qlock);
	Uint32 base = next_user_event;
	next_user_event += (Uint32)(n > 0 ? n : 0);
	pthread_mutex_unlock(&qlock);
	return base;
}

int SDL_PushEvent(SDL_Event *ev) {
	if (!ev) return -1;
	pthread_mutex_lock(&qlock);
	if (qlen == QMAX) { pthread_mutex_unlock(&qlock); return 0; }
	queue[(qhead + qlen) % QMAX] = *ev;
	qlen++;
	pthread_cond_signal(&qcond);
	pthread_mutex_unlock(&qlock);
	return 1;
}

int SDL_PollEvent(SDL_Event *ev) {
	pthread_mutex_lock(&qlock);
	int have = qlen > 0;
	if (have && ev) { *ev = queue[qhead]; qhead = (qhead + 1) % QMAX; qlen--; }
	pthread_mutex_unlock(&qlock);
	return have;
}

int SDL_WaitEvent(SDL_Event *ev) {
	pthread_mutex_lock(&qlock);
	while (qlen == 0) pthread_cond_wait(&qcond, &qlock);
	if (ev) { *ev = queue[qhead]; qhead = (qhead + 1) % QMAX; qlen--; }
	pthread_mutex_unlock(&qlock);
	return 1;
}
