// The core's WebRTC (pine.mobile.core.WebRtc) on Google's libwebrtc, LiveKit's build without video
// codecs (io.github.webrtc-sdk:android-prefixed-stripped, its classes under livekit.org.webrtc): a
// peer connection with two data channels (`pine-control` + `pine-bulk`), and nothing else of the
// library is used. No track, no capturer, no audio is ever made, so nothing asks for the camera or
// the microphone. The meeting, signals and channels are the core's (Peer.kt, NativeAccess.kt),
// which its tests prove on libdatachannel; this file is proven on the emulator
// (androidTest/.../LibWebRtcTest.kt, run by `npm run smoke -- --transport-only` in mobile/).
package dev.pmndre.pine

import android.content.Context
import livekit.org.webrtc.DataChannel
import livekit.org.webrtc.IceCandidate
import livekit.org.webrtc.MediaConstraints
import livekit.org.webrtc.MediaStream
import livekit.org.webrtc.PeerConnection
import livekit.org.webrtc.PeerConnectionFactory
import livekit.org.webrtc.RtpReceiver
import livekit.org.webrtc.SdpObserver
import livekit.org.webrtc.SessionDescription
import pine.mobile.core.BULK_LABEL
import pine.mobile.core.CONTROL_LABEL
import pine.mobile.core.LOW
import pine.mobile.core.NativePeerChannel
import pine.mobile.core.NativePeerEvents
import pine.mobile.core.WebRtc
import java.net.URI
import java.nio.Buffer
import java.nio.ByteBuffer
import java.util.Timer
import java.util.TimerTask
import java.util.concurrent.atomic.AtomicBoolean

class LibWebRtc(context: Context) : WebRtc {
	private val app = context.applicationContext

	// Made when first needed, on the thread that connects: loading the library and starting its threads
	// takes a moment, and an app that never reaches a paired computer never pays for it.
	private val factory: PeerConnectionFactory by lazy {
		PeerConnectionFactory.initialize(PeerConnectionFactory.InitializationOptions.builder(app).createInitializationOptions())
		PeerConnectionFactory.builder().createPeerConnectionFactory()
	}

	override fun offerNative(ice: List<URI>, events: NativePeerEvents): NativePeerChannel {
		val config = PeerConnection.RTCConfiguration(ice.map(::server)).apply {
			sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
			continualGatheringPolicy = PeerConnection.ContinualGatheringPolicy.GATHER_ONCE
		}
		val ended = AtomicBoolean()
		val timerLock = Any()
		var disconnectTimer: Timer? = null
		fun cancelDisconnectTimer() = synchronized(timerLock) {
			disconnectTimer?.cancel()
			disconnectTimer = null
		}
		val end = {
			cancelDisconnectTimer()
			if (ended.compareAndSet(false, true)) events.ended()
		}
		fun scheduleDisconnectGrace() = synchronized(timerLock) {
			if (ended.get() || disconnectTimer != null) return@synchronized
			val t = Timer("pine-ice-grace", true)
			disconnectTimer = t
			t.schedule(object : TimerTask() {
				override fun run() {
					end()
				}
			}, DISCONNECTED_GRACE_MS)
		}

		val pc = factory.createPeerConnection(config, object : PeerConnection.Observer {
			override fun onIceCandidate(candidate: IceCandidate) = events.candidate(candidate.sdp.removePrefix("a="), candidate.sdpMid ?: "0")

			override fun onConnectionChange(state: PeerConnection.PeerConnectionState) {
				when (state) {
					PeerConnection.PeerConnectionState.CONNECTED -> cancelDisconnectTimer()
					PeerConnection.PeerConnectionState.DISCONNECTED -> scheduleDisconnectGrace()
					PeerConnection.PeerConnectionState.FAILED, PeerConnection.PeerConnectionState.CLOSED -> end()
					else -> Unit
				}
			}

			override fun onIceConnectionChange(state: PeerConnection.IceConnectionState) {
				when (state) {
					PeerConnection.IceConnectionState.CONNECTED, PeerConnection.IceConnectionState.COMPLETED -> cancelDisconnectTimer()
					PeerConnection.IceConnectionState.DISCONNECTED -> scheduleDisconnectGrace()
					PeerConnection.IceConnectionState.FAILED -> end()
					else -> Unit
				}
			}

			override fun onSignalingChange(state: PeerConnection.SignalingState) = Unit
			override fun onIceConnectionReceivingChange(receiving: Boolean) = Unit
			override fun onIceGatheringChange(state: PeerConnection.IceGatheringState) = Unit
			override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>) = Unit
			override fun onAddStream(stream: MediaStream) = Unit
			override fun onRemoveStream(stream: MediaStream) = Unit
			override fun onDataChannel(channel: DataChannel) = Unit
			override fun onRenegotiationNeeded() = Unit
			override fun onAddTrack(receiver: RtpReceiver, streams: Array<out MediaStream>) = Unit
		}) ?: throw IllegalStateException("libwebrtc made no peer connection.")

		val controlDc = pc.createDataChannel(CONTROL_LABEL, DataChannel.Init().apply { ordered = true })
		val bulkDc = pc.createDataChannel(BULK_LABEL, DataChannel.Init().apply { ordered = true })

		controlDc.registerObserver(object : DataChannel.Observer {
			override fun onStateChange() {
				when (controlDc.state()) {
					DataChannel.State.OPEN -> events.controlOpen()
					DataChannel.State.CLOSING, DataChannel.State.CLOSED -> end()
					else -> Unit
				}
			}

			override fun onMessage(buffer: DataChannel.Buffer) {
				if (!buffer.binary) return
				events.controlMessage(ByteArray(buffer.data.remaining()).also { buffer.data.get(it) })
			}

			override fun onBufferedAmountChange(previous: Long) {
				if (previous > LOW && controlDc.bufferedAmount() <= LOW) events.controlDrained()
			}
		})

		bulkDc.registerObserver(object : DataChannel.Observer {
			override fun onStateChange() {
				when (bulkDc.state()) {
					DataChannel.State.OPEN -> events.bulkOpen()
					DataChannel.State.CLOSING, DataChannel.State.CLOSED -> end()
					else -> Unit
				}
			}

			override fun onMessage(buffer: DataChannel.Buffer) {
				if (!buffer.binary) return
				events.bulkMessage(ByteArray(buffer.data.remaining()).also { buffer.data.get(it) })
			}

			override fun onBufferedAmountChange(previous: Long) {
				if (previous > LOW && bulkDc.bufferedAmount() <= LOW) events.bulkDrained()
			}
		})

		pc.createOffer(object : Sdp() {
			override fun onCreateSuccess(description: SessionDescription) {
				pc.setLocalDescription(object : Sdp() {
					override fun onSetSuccess() = events.description("offer", description.description)
				}, description)
			}
		}, MediaConstraints())

		return object : NativePeerChannel {
			override fun answer(sdp: String) = pc.setRemoteDescription(Sdp(), SessionDescription(SessionDescription.Type.ANSWER, sdp))

			override fun candidate(candidate: String, mid: String) {
				pc.addIceCandidate(IceCandidate(mid, 0, candidate))
			}

			override fun sendControl(bytes: ByteArray, offset: Int, length: Int) {
				val piece = ByteBuffer.allocateDirect(length).put(bytes, offset, length)
				(piece as Buffer).flip()
				if (!controlDc.send(DataChannel.Buffer(piece, true))) throw IllegalStateException("The control channel took nothing.")
			}

			override fun sendBulk(bytes: ByteArray, offset: Int, length: Int) {
				val piece = ByteBuffer.allocateDirect(length).put(bytes, offset, length)
				(piece as Buffer).flip()
				if (!bulkDc.send(DataChannel.Buffer(piece, true))) throw IllegalStateException("The bulk channel took nothing.")
			}

			override fun controlBuffered(): Long = controlDc.bufferedAmount()
			override fun bulkBuffered(): Long = bulkDc.bufferedAmount()

			override fun close() {
				cancelDisconnectTimer()
				runCatching { controlDc.unregisterObserver() }
				runCatching { bulkDc.unregisterObserver() }
				runCatching { controlDc.close() }
				runCatching { bulkDc.close() }
				runCatching { pc.close() }
				end()
				runCatching { controlDc.dispose() }
				runCatching { bulkDc.dispose() }
				runCatching { pc.dispose() }
			}
		}
	}

	private companion object {
		const val DISCONNECTED_GRACE_MS = 3_000L
	}

	/** An ICE server: a STUN or TURN address, with the name and password a TURN address may carry. */
	private fun server(uri: URI): PeerConnection.IceServer {
		val info = uri.rawUserInfo
		if (info == null) return PeerConnection.IceServer.builder(uri.toString()).createIceServer()
		val (user, password) = info.split(":", limit = 2).let { it[0] to it.getOrElse(1) { "" } }
		val plain = URI(uri.scheme, uri.rawSchemeSpecificPart.substringAfter("@"), null).toString()
		return PeerConnection.IceServer.builder(plain).setUsername(user).setPassword(password).createIceServer()
	}

	/** An SDP observer that does nothing: what is not overridden only fails quietly, as the time limit then decides. */
	private open class Sdp : SdpObserver {
		override fun onCreateSuccess(description: SessionDescription) = Unit
		override fun onSetSuccess() = Unit
		override fun onCreateFailure(error: String?) = Unit
		override fun onSetFailure(error: String?) = Unit
	}
}
