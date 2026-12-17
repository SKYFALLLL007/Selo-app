package com.selo.messenger;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.MediaRecorder;
import android.os.Build;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;
import org.webrtc.AudioSource;
import org.webrtc.AudioTrack;
import org.webrtc.CandidatePairChangeEvent;
import org.webrtc.DataChannel;
import org.webrtc.IceCandidate;
import org.webrtc.IceCandidateErrorEvent;
import org.webrtc.MediaConstraints;
import org.webrtc.MediaStream;
import org.webrtc.MediaStreamTrack;
import org.webrtc.PeerConnection;
import org.webrtc.PeerConnectionFactory;
import org.webrtc.RTCStats;
import org.webrtc.RTCStatsReport;
import org.webrtc.RtpParameters;
import org.webrtc.RtpReceiver;
import org.webrtc.RtpSender;
import org.webrtc.RtpTransceiver;
import org.webrtc.SdpObserver;
import org.webrtc.SessionDescription;
import org.webrtc.audio.JavaAudioDeviceModule;

public class SeloNativeVoiceEngine {
    private static volatile boolean webrtcInitialized = false;

    private final MainActivity activity;
    private final SeloNativeBridge bridge;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor();

    private PeerConnectionFactory factory;
    private JavaAudioDeviceModule audioDeviceModule;
    private PeerConnection peerConnection;
    private AudioSource audioSource;
    private AudioTrack localAudioTrack;
    private RtpSender localAudioSender;

    private volatile String activeCallId = null;
    private volatile boolean isMuted = false;
    private volatile boolean remoteDescriptionReady = false;
    private volatile boolean localSdpEmitted = false;
    private volatile boolean connectedNotified = false;
    private volatile boolean failureEmitted = false;
    private volatile long callStartedAtMs = 0L;
    private volatile long negotiationStartedAtMs = 0L;
    private volatile long lastInboundPackets = -1L;
    private volatile long lastInboundAdvancedAtMs = 0L;
    private volatile int highLossStreak = 0;

    private final List<IceCandidate> pendingRemoteCandidates = new ArrayList<>();
    private final List<IceCandidate> pendingLocalCandidates = new ArrayList<>();
    private ScheduledFuture<?> statsFuture = null;
    private ScheduledFuture<?> disconnectGraceFuture = null;

    public SeloNativeVoiceEngine(MainActivity activity, SeloNativeBridge bridge) {
        this.activity = activity;
        this.bridge = bridge;
    }

    private void emitEvent(JSONObject payload) {
        try {
            activity.dispatchCustomEvent("selo:native-call-event", payload.toString());
        } catch (Throwable ignored) {
        }
    }

    private void emitFailure(String callId, String reason) {
        if (callId == null || !callId.equals(activeCallId) || failureEmitted) return;
        failureEmitted = true;
        try {
            JSONObject obj = new JSONObject();
            obj.put("type", "failed");
            obj.put("callId", callId);
            obj.put("reason", reason != null ? reason : "native_failed");
            emitEvent(obj);
        } catch (Throwable ignored) {
        }
    }

    private boolean ensureFactory() {
        if (factory != null && audioDeviceModule != null) {
            return true;
        }
        try {
            Context appCtx = activity.getApplicationContext();
            if (!webrtcInitialized) {
                try {
                    PeerConnectionFactory.InitializationOptions initOptions =
                        PeerConnectionFactory.InitializationOptions.builder(appCtx)
                            .setEnableInternalTracer(false)
                            .createInitializationOptions();
                    PeerConnectionFactory.initialize(initOptions);
                    webrtcInitialized = true;
                } catch (Throwable initErr) {
                    return false;
                }
            }

            JavaAudioDeviceModule.Builder admBuilder = JavaAudioDeviceModule.builder(appCtx)
                .setAudioSource(MediaRecorder.AudioSource.VOICE_COMMUNICATION)
                .setUseHardwareAcousticEchoCanceler(JavaAudioDeviceModule.isBuiltInAcousticEchoCancelerSupported())
                .setUseHardwareNoiseSuppressor(JavaAudioDeviceModule.isBuiltInNoiseSuppressorSupported())
                .setUseStereoInput(false)
                .setUseStereoOutput(false)
                .setUseLowLatency(true)
                .setAudioRecordStateCallback(new JavaAudioDeviceModule.AudioRecordStateCallback() {
                    @Override
                    public void onWebRtcAudioRecordStart() {
                        bridge.reassertVoiceCallAudioRouting();
                    }

                    @Override
                    public void onWebRtcAudioRecordStop() {
                    }
                })
                .setAudioTrackStateCallback(new JavaAudioDeviceModule.AudioTrackStateCallback() {
                    @Override
                    public void onWebRtcAudioTrackStart() {
                        bridge.reassertVoiceCallAudioRouting();
                    }

                    @Override
                    public void onWebRtcAudioTrackStop() {
                    }
                })
                .setAudioRecordErrorCallback(new JavaAudioDeviceModule.AudioRecordErrorCallback() {
                    @Override
                    public void onWebRtcAudioRecordInitError(String errorMessage) {
                        emitFailure(activeCallId, "audio_record_init:" + errorMessage);
                    }

                    @Override
                    public void onWebRtcAudioRecordStartError(
                        JavaAudioDeviceModule.AudioRecordStartErrorCode errorCode,
                        String errorMessage
                    ) {
                        emitFailure(activeCallId, "audio_record_start:" + errorMessage);
                    }

                    @Override
                    public void onWebRtcAudioRecordError(String errorMessage) {
                    }
                })
                .setAudioTrackErrorCallback(new JavaAudioDeviceModule.AudioTrackErrorCallback() {
                    @Override
                    public void onWebRtcAudioTrackInitError(String errorMessage) {
                        emitFailure(activeCallId, "audio_track_init:" + errorMessage);
                    }

                    @Override
                    public void onWebRtcAudioTrackStartError(
                        JavaAudioDeviceModule.AudioTrackStartErrorCode errorCode,
                        String errorMessage
                    ) {
                        emitFailure(activeCallId, "audio_track_start:" + errorMessage);
                    }

                    @Override
                    public void onWebRtcAudioTrackError(String errorMessage) {
                    }
                });

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build();
                admBuilder.setAudioAttributes(attrs);
            }

            audioDeviceModule = admBuilder.createAudioDeviceModule();

            PeerConnectionFactory.Options options = new PeerConnectionFactory.Options();
            factory = PeerConnectionFactory.builder()
                .setOptions(options)
                .setAudioDeviceModule(audioDeviceModule)
                .createPeerConnectionFactory();
            return factory != null;
        } catch (Throwable err) {
            return false;
        }
    }

    private List<PeerConnection.IceServer> parseIceServers(String iceServersJson) {
        List<PeerConnection.IceServer> list = new ArrayList<>();
        try {
            if (iceServersJson != null && !iceServersJson.trim().isEmpty()) {
                JSONArray arr = new JSONArray(iceServersJson);
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject item = arr.optJSONObject(i);
                    if (item == null) continue;
                    List<String> urls = new ArrayList<>();
                    Object rawUrls = item.opt("urls");
                    if (rawUrls instanceof String) {
                        String u = ((String) rawUrls).trim();
                        if (!u.isEmpty()) urls.add(u);
                    } else if (rawUrls instanceof JSONArray) {
                        JSONArray uArr = (JSONArray) rawUrls;
                        for (int j = 0; j < uArr.length(); j++) {
                            String u = uArr.optString(j, "").trim();
                            if (!u.isEmpty()) urls.add(u);
                        }
                    }
                    if (urls.isEmpty()) continue;
                    PeerConnection.IceServer.Builder builder = PeerConnection.IceServer.builder(urls);
                    String username = item.optString("username", "").trim();
                    String credential = item.optString("credential", "").trim();
                    if (!username.isEmpty()) builder.setUsername(username);
                    if (!credential.isEmpty()) builder.setPassword(credential);
                    list.add(builder.createIceServer());
                }
            }
        } catch (Throwable ignored) {
        }
        if (list.isEmpty()) {
            list.add(PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer());
            list.add(PeerConnection.IceServer.builder("stun:stun1.l.google.com:19302").createIceServer());
            list.add(PeerConnection.IceServer.builder("stun:stun.cloudflare.com:3478").createIceServer());
        }
        return list;
    }

    private static String tuneOpusSdp(String sdp) {
        if (sdp == null || sdp.isEmpty()) return sdp;
        String[] lines = sdp.split("\r\n");
        String opusPt = null;
        Pattern rtpmapPattern = Pattern.compile("^a=rtpmap:(\\d+)\\s+opus/48000(?:/2)?", Pattern.CASE_INSENSITIVE);
        for (String line : lines) {
            Matcher m = rtpmapPattern.matcher(line);
            if (m.find()) {
                opusPt = m.group(1);
                break;
            }
        }
        if (opusPt == null) return sdp;

        String opusParams = "minptime=10;useinbandfec=1;usedtx=1;cbr=0;maxplaybackrate=16000;sprop-maxcapturerate=16000;maxaveragebitrate=24000";
        String fmtpPrefix = "a=fmtp:" + opusPt + " ";
        boolean updatedFmtp = false;
        boolean hasBandwidthLine = false;
        List<String> out = new ArrayList<>(lines.length + 2);

        for (String line : lines) {
            if (line.startsWith("b=AS:")) {
                hasBandwidthLine = true;
                out.add("b=AS:28");
                continue;
            }
            if (line.startsWith(fmtpPrefix)) {
                updatedFmtp = true;
                String existing = line.substring(fmtpPrefix.length());
                String merged = existing.trim();
                if (!merged.contains("usedtx=")) merged += ";usedtx=1";
                if (!merged.contains("useinbandfec=")) merged += ";useinbandfec=1";
                if (!merged.contains("cbr=")) merged += ";cbr=0";
                if (!merged.contains("maxplaybackrate=")) merged += ";maxplaybackrate=16000";
                if (!merged.contains("maxaveragebitrate=")) merged += ";maxaveragebitrate=24000";
                out.add(fmtpPrefix + merged);
                continue;
            }
            out.add(line);
            if (line.startsWith("m=audio ") && !hasBandwidthLine) {
                out.add("b=AS:28");
                hasBandwidthLine = true;
            }
        }

        if (!updatedFmtp) {
            List<String> withFmtp = new ArrayList<>(out.size() + 1);
            String targetRtpmap = "a=rtpmap:" + opusPt + " ";
            for (String line : out) {
                withFmtp.add(line);
                if (line.startsWith(targetRtpmap)) {
                    withFmtp.add(fmtpPrefix + opusParams);
                }
            }
            out = withFmtp;
        }

        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < out.size(); i++) {
            sb.append(out.get(i));
            if (i < out.size() - 1) sb.append("\r\n");
        }
        if (sdp.endsWith("\r\n")) sb.append("\r\n");
        return sb.toString();
    }

    private void teardownPeerResourcesLocked() {
        if (statsFuture != null) {
            statsFuture.cancel(false);
            statsFuture = null;
        }
        if (disconnectGraceFuture != null) {
            disconnectGraceFuture.cancel(false);
            disconnectGraceFuture = null;
        }
        pendingRemoteCandidates.clear();
        pendingLocalCandidates.clear();
        remoteDescriptionReady = false;
        localSdpEmitted = false;
        connectedNotified = false;
        negotiationStartedAtMs = 0L;
        localAudioSender = null;

        if (localAudioTrack != null) {
            try {
                localAudioTrack.setEnabled(false);
                localAudioTrack.dispose();
            } catch (Throwable ignored) {
            }
            localAudioTrack = null;
        }
        if (audioSource != null) {
            try {
                audioSource.dispose();
            } catch (Throwable ignored) {
            }
            audioSource = null;
        }
        if (peerConnection != null) {
            try {
                peerConnection.close();
            } catch (Throwable ignored) {
            }
            try {
                peerConnection.dispose();
            } catch (Throwable ignored) {
            }
            peerConnection = null;
        }
        if (audioDeviceModule != null) {
            try {
                audioDeviceModule.setMicrophoneMute(false);
                audioDeviceModule.setSpeakerMute(false);
            } catch (Throwable ignored) {
            }
        }
    }

    private void emitIceCandidateEvent(String callId, IceCandidate candidate) {
        if (candidate == null || !callId.equals(activeCallId) || failureEmitted) return;
        try {
            JSONObject candJson = new JSONObject();
            candJson.put("candidate", candidate.sdp);
            candJson.put("sdpMid", candidate.sdpMid);
            candJson.put("sdpMLineIndex", candidate.sdpMLineIndex);

            JSONObject obj = new JSONObject();
            obj.put("type", "ice");
            obj.put("callId", callId);
            obj.put("candidate", candJson);
            emitEvent(obj);
        } catch (Throwable ignored) {
        }
    }

    private void flushPendingLocalCandidatesLocked(String callId) {
        if (!localSdpEmitted || pendingLocalCandidates.isEmpty()) return;
        for (IceCandidate cand : pendingLocalCandidates) {
            emitIceCandidateEvent(callId, cand);
        }
        pendingLocalCandidates.clear();
    }

    private void flushPendingRemoteCandidatesLocked() {
        if (peerConnection == null || !remoteDescriptionReady) return;
        for (IceCandidate cand : pendingRemoteCandidates) {
            try {
                peerConnection.addIceCandidate(cand);
            } catch (Throwable ignored) {
            }
        }
        pendingRemoteCandidates.clear();
    }

    private void applySenderBitrateCap() {
        try {
            if (localAudioSender == null) return;
            RtpParameters params = localAudioSender.getParameters();
            if (params != null && params.encodings != null) {
                for (RtpParameters.Encoding enc : params.encodings) {
                    enc.maxBitrateBps = Integer.valueOf(26000);
                }
                localAudioSender.setParameters(params);
            }
        } catch (Throwable ignored) {
        }
    }

    private void startStatsWatchdog(String callId) {
        if (statsFuture != null) {
            statsFuture.cancel(false);
            statsFuture = null;
        }
        lastInboundPackets = -1L;
        lastInboundAdvancedAtMs = System.currentTimeMillis();
        highLossStreak = 0;

        statsFuture = scheduler.scheduleAtFixedRate(() -> {
            executor.execute(() -> {
                if (!callId.equals(activeCallId) || peerConnection == null || failureEmitted) return;
                try {
                    peerConnection.getStats((RTCStatsReport report) -> {
                        if (report == null || !callId.equals(activeCallId) || failureEmitted) return;
                        long now = System.currentTimeMillis();
                        long inboundPackets = 0L;
                        boolean foundInbound = false;
                        double maxLoss = 0.0;

                        for (RTCStats stat : report.getStatsMap().values()) {
                            String type = stat.getType();
                            Map<String, Object> members = stat.getMembers();
                            if (members == null) continue;

                            if ("inbound-rtp".equals(type)) {
                                Object kindObj = members.get("kind");
                                Object mediaObj = members.get("mediaType");
                                String kind = kindObj != null ? String.valueOf(kindObj) : (mediaObj != null ? String.valueOf(mediaObj) : "");
                                if ("audio".equals(kind)) {
                                    Object pktObj = members.get("packetsReceived");
                                    if (pktObj instanceof Number) {
                                        inboundPackets += ((Number) pktObj).longValue();
                                        foundInbound = true;
                                    }
                                }
                            } else if ("remote-inbound-rtp".equals(type)) {
                                Object kindObj = members.get("kind");
                                String kind = kindObj != null ? String.valueOf(kindObj) : "";
                                if ("audio".equals(kind)) {
                                    Object lostObj = members.get("fractionLost");
                                    if (lostObj instanceof Number) {
                                        double fl = ((Number) lostObj).doubleValue();
                                        if (fl > maxLoss) maxLoss = fl;
                                    }
                                }
                            }
                        }

                        if (foundInbound) {
                            if (inboundPackets > lastInboundPackets) {
                                lastInboundPackets = inboundPackets;
                                lastInboundAdvancedAtMs = now;
                            } else if (connectedNotified && now - lastInboundAdvancedAtMs >= 5000L) {
                                executor.execute(() -> emitFailure(callId, "media_stalled"));
                                return;
                            }
                        }

                        if (connectedNotified && maxLoss > 0.25) {
                            highLossStreak++;
                            if (highLossStreak >= 2) {
                                executor.execute(() -> emitFailure(callId, "high_packet_loss"));
                            }
                        } else {
                            highLossStreak = 0;
                        }

                        if (!connectedNotified && remoteDescriptionReady && negotiationStartedAtMs > 0L && now - negotiationStartedAtMs >= 9_000L) {
                            executor.execute(() -> emitFailure(callId, "connect_timeout"));
                        }
                    });
                } catch (Throwable ignored) {
                }
            });
        }, 2000L, 2000L, TimeUnit.MILLISECONDS);
    }

    public boolean startCall(String callId, boolean isOfferer, String remoteOfferSdp, String iceServersJson) {
        if (callId == null || callId.trim().isEmpty()) return false;
        isMuted = false;
        bridge.setVoiceCallAudioMode(true);

        executor.execute(() -> {
            teardownPeerResourcesLocked();
            activeCallId = callId;
            failureEmitted = false;
            callStartedAtMs = System.currentTimeMillis();

            if (!ensureFactory()) {
                emitFailure(callId, "factory_init_failed");
                return;
            }

            try {
                List<PeerConnection.IceServer> iceServers = parseIceServers(iceServersJson);
                PeerConnection.RTCConfiguration rtcConfig = new PeerConnection.RTCConfiguration(iceServers);
                rtcConfig.sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN;
                rtcConfig.continualGatheringPolicy = PeerConnection.ContinualGatheringPolicy.GATHER_CONTINUALLY;
                rtcConfig.bundlePolicy = PeerConnection.BundlePolicy.MAXBUNDLE;
                rtcConfig.rtcpMuxPolicy = PeerConnection.RtcpMuxPolicy.REQUIRE;
                rtcConfig.iceCandidatePoolSize = 2;
                rtcConfig.audioJitterBufferMaxPackets = 120;
                rtcConfig.audioJitterBufferFastAccelerate = true;
                rtcConfig.enableDscp = true;

                peerConnection = factory.createPeerConnection(rtcConfig, new PeerConnection.Observer() {
                    @Override
                    public void onSignalingChange(PeerConnection.SignalingState signalingState) {
                    }

                    @Override
                    public void onIceConnectionChange(PeerConnection.IceConnectionState newState) {
                        executor.execute(() -> {
                            if (!callId.equals(activeCallId) || failureEmitted) return;
                            if (
                                newState == PeerConnection.IceConnectionState.CONNECTED ||
                                newState == PeerConnection.IceConnectionState.COMPLETED
                            ) {
                                if (disconnectGraceFuture != null) {
                                    disconnectGraceFuture.cancel(false);
                                    disconnectGraceFuture = null;
                                }
                                bridge.reassertVoiceCallAudioRouting();
                                if (!connectedNotified) {
                                    connectedNotified = true;
                                    try {
                                        JSONObject obj = new JSONObject();
                                        obj.put("type", "connected");
                                        obj.put("callId", callId);
                                        emitEvent(obj);
                                    } catch (Throwable ignored) {
                                    }
                                }
                            } else if (newState == PeerConnection.IceConnectionState.FAILED) {
                                emitFailure(callId, "ice_failed");
                            } else if (newState == PeerConnection.IceConnectionState.DISCONNECTED) {
                                if (disconnectGraceFuture != null) disconnectGraceFuture.cancel(false);
                                disconnectGraceFuture = scheduler.schedule(() -> executor.execute(() -> {
                                    if (!callId.equals(activeCallId) || peerConnection == null || failureEmitted) return;
                                    PeerConnection.IceConnectionState st = peerConnection.iceConnectionState();
                                    if (
                                        st == PeerConnection.IceConnectionState.DISCONNECTED ||
                                        st == PeerConnection.IceConnectionState.FAILED
                                    ) {
                                        emitFailure(callId, "ice_disconnected");
                                    }
                                }), 4500L, TimeUnit.MILLISECONDS);
                            }
                        });
                    }

                    @Override
                    public void onStandardizedIceConnectionChange(PeerConnection.IceConnectionState newState) {
                    }

                    @Override
                    public void onConnectionChange(PeerConnection.PeerConnectionState newState) {
                        executor.execute(() -> {
                            if (!callId.equals(activeCallId) || failureEmitted) return;
                            if (newState == PeerConnection.PeerConnectionState.CONNECTED) {
                                bridge.reassertVoiceCallAudioRouting();
                                if (!connectedNotified) {
                                    connectedNotified = true;
                                    try {
                                        JSONObject obj = new JSONObject();
                                        obj.put("type", "connected");
                                        obj.put("callId", callId);
                                        emitEvent(obj);
                                    } catch (Throwable ignored) {
                                    }
                                }
                            } else if (newState == PeerConnection.PeerConnectionState.FAILED) {
                                emitFailure(callId, "pc_failed");
                            }
                        });
                    }

                    @Override
                    public void onIceConnectionReceivingChange(boolean receiving) {
                    }

                    @Override
                    public void onIceGatheringChange(PeerConnection.IceGatheringState iceGatheringState) {
                    }

                    @Override
                    public void onIceCandidate(IceCandidate candidate) {
                        executor.execute(() -> {
                            if (candidate == null || !callId.equals(activeCallId) || failureEmitted) return;
                            if (!localSdpEmitted) {
                                pendingLocalCandidates.add(candidate);
                                return;
                            }
                            emitIceCandidateEvent(callId, candidate);
                        });
                    }

                    @Override
                    public void onIceCandidateError(IceCandidateErrorEvent event) {
                    }

                    @Override
                    public void onIceCandidatesRemoved(IceCandidate[] candidates) {
                    }

                    @Override
                    public void onSelectedCandidatePairChanged(CandidatePairChangeEvent event) {
                    }

                    @Override
                    public void onAddStream(MediaStream mediaStream) {
                    }

                    @Override
                    public void onRemoveStream(MediaStream mediaStream) {
                    }

                    @Override
                    public void onDataChannel(DataChannel dataChannel) {
                    }

                    @Override
                    public void onRenegotiationNeeded() {
                    }

                    @Override
                    public void onAddTrack(RtpReceiver receiver, MediaStream[] mediaStreams) {
                    }

                    @Override
                    public void onRemoveTrack(RtpReceiver receiver) {
                    }

                    @Override
                    public void onTrack(RtpTransceiver transceiver) {
                        try {
                            if (transceiver != null && transceiver.getReceiver() != null) {
                                MediaStreamTrack track = transceiver.getReceiver().track();
                                if (track != null) {
                                    track.setEnabled(true);
                                }
                            }
                            bridge.reassertVoiceCallAudioRouting();
                        } catch (Throwable ignored) {
                        }
                    }
                });

                if (peerConnection == null) {
                    emitFailure(callId, "peer_connection_null");
                    return;
                }

                MediaConstraints audioConstraints = new MediaConstraints();
                audioConstraints.mandatory.add(new MediaConstraints.KeyValuePair("googEchoCancellation", "true"));
                audioConstraints.mandatory.add(new MediaConstraints.KeyValuePair("googAutoGainControl", "true"));
                audioConstraints.mandatory.add(new MediaConstraints.KeyValuePair("googNoiseSuppression", "true"));
                audioConstraints.mandatory.add(new MediaConstraints.KeyValuePair("googHighpassFilter", "true"));
                audioConstraints.mandatory.add(new MediaConstraints.KeyValuePair("googTypingNoiseDetection", "true"));
                audioConstraints.mandatory.add(new MediaConstraints.KeyValuePair("googAudioMirroring", "false"));

                audioSource = factory.createAudioSource(audioConstraints);
                localAudioTrack = factory.createAudioTrack("selo-voice-track", audioSource);
                localAudioTrack.setEnabled(!isMuted);
                if (audioDeviceModule != null) {
                    audioDeviceModule.setMicrophoneMute(isMuted);
                }

                localAudioSender = peerConnection.addTrack(
                    localAudioTrack,
                    Collections.singletonList("selo-voice-stream")
                );
                applySenderBitrateCap();

                MediaConstraints sdpConstraints = new MediaConstraints();
                sdpConstraints.mandatory.add(new MediaConstraints.KeyValuePair("OfferToReceiveAudio", "true"));
                sdpConstraints.mandatory.add(new MediaConstraints.KeyValuePair("OfferToReceiveVideo", "false"));

                if (isOfferer) {
                    peerConnection.createOffer(new SdpObserver() {
                        @Override
                        public void onCreateSuccess(SessionDescription sdp) {
                            executor.execute(() -> {
                                if (!callId.equals(activeCallId) || peerConnection == null) return;
                                String tuned = tuneOpusSdp(sdp.description);
                                SessionDescription localSdp = new SessionDescription(sdp.type, tuned);
                                peerConnection.setLocalDescription(new SdpObserver() {
                                    @Override
                                    public void onCreateSuccess(SessionDescription s) {
                                    }

                                    @Override
                                    public void onSetSuccess() {
                                        executor.execute(() -> {
                                            if (!callId.equals(activeCallId) || failureEmitted) return;
                                            try {
                                                JSONObject obj = new JSONObject();
                                                obj.put("type", "offer");
                                                obj.put("callId", callId);
                                                obj.put("sdp", tuned);
                                                emitEvent(obj);
                                            } catch (Throwable ignored) {
                                            }
                                            localSdpEmitted = true;
                                            flushPendingLocalCandidatesLocked(callId);
                                        });
                                    }

                                    @Override
                                    public void onCreateFailure(String error) {
                                    }

                                    @Override
                                    public void onSetFailure(String error) {
                                        emitFailure(callId, "set_local_offer:" + error);
                                    }
                                }, localSdp);
                            });
                        }

                        @Override
                        public void onSetSuccess() {
                        }

                        @Override
                        public void onCreateFailure(String error) {
                            executor.execute(() -> emitFailure(callId, "create_offer:" + error));
                        }

                        @Override
                        public void onSetFailure(String error) {
                        }
                    }, sdpConstraints);
                } else {
                    if (remoteOfferSdp == null || remoteOfferSdp.trim().isEmpty()) {
                        emitFailure(callId, "missing_remote_offer");
                        return;
                    }
                    SessionDescription remoteDesc = new SessionDescription(
                        SessionDescription.Type.OFFER,
                        remoteOfferSdp
                    );
                    peerConnection.setRemoteDescription(new SdpObserver() {
                        @Override
                        public void onCreateSuccess(SessionDescription s) {
                        }

                        @Override
                        public void onSetSuccess() {
                            executor.execute(() -> {
                                if (!callId.equals(activeCallId) || peerConnection == null) return;
                                remoteDescriptionReady = true;
                                negotiationStartedAtMs = System.currentTimeMillis();
                                flushPendingRemoteCandidatesLocked();
                                peerConnection.createAnswer(new SdpObserver() {
                                    @Override
                                    public void onCreateSuccess(SessionDescription answerSdp) {
                                        executor.execute(() -> {
                                            if (!callId.equals(activeCallId) || peerConnection == null) return;
                                            String tuned = tuneOpusSdp(answerSdp.description);
                                            SessionDescription localAnswer = new SessionDescription(answerSdp.type, tuned);
                                            peerConnection.setLocalDescription(new SdpObserver() {
                                                @Override
                                                public void onCreateSuccess(SessionDescription s) {
                                                }

                                                @Override
                                                public void onSetSuccess() {
                                                    executor.execute(() -> {
                                                        if (!callId.equals(activeCallId) || failureEmitted) return;
                                                        applySenderBitrateCap();
                                                        try {
                                                            JSONObject obj = new JSONObject();
                                                            obj.put("type", "answer");
                                                            obj.put("callId", callId);
                                                            obj.put("sdp", tuned);
                                                            emitEvent(obj);
                                                        } catch (Throwable ignored) {
                                                        }
                                                        localSdpEmitted = true;
                                                        flushPendingLocalCandidatesLocked(callId);
                                                    });
                                                }

                                                @Override
                                                public void onCreateFailure(String error) {
                                                }

                                                @Override
                                                public void onSetFailure(String error) {
                                                    emitFailure(callId, "set_local_answer:" + error);
                                                }
                                            }, localAnswer);
                                        });
                                    }

                                    @Override
                                    public void onSetSuccess() {
                                    }

                                    @Override
                                    public void onCreateFailure(String error) {
                                        executor.execute(() -> emitFailure(callId, "create_answer:" + error));
                                    }

                                    @Override
                                    public void onSetFailure(String error) {
                                    }
                                }, sdpConstraints);
                            });
                        }

                        @Override
                        public void onCreateFailure(String error) {
                        }

                        @Override
                        public void onSetFailure(String error) {
                            executor.execute(() -> emitFailure(callId, "set_remote_offer:" + error));
                        }
                    }, remoteDesc);
                }

                startStatsWatchdog(callId);
            } catch (Throwable err) {
                emitFailure(callId, "start_exception:" + err.getMessage());
            }
        });

        return true;
    }

    public void handleAnswer(String callId, String answerSdp) {
        if (callId == null || answerSdp == null || answerSdp.trim().isEmpty()) return;
        executor.execute(() -> {
            if (!callId.equals(activeCallId) || peerConnection == null) return;
            try {
                SessionDescription remoteAnswer = new SessionDescription(
                    SessionDescription.Type.ANSWER,
                    answerSdp
                );
                peerConnection.setRemoteDescription(new SdpObserver() {
                    @Override
                    public void onCreateSuccess(SessionDescription s) {
                    }

                    @Override
                    public void onSetSuccess() {
                        executor.execute(() -> {
                            if (!callId.equals(activeCallId) || peerConnection == null) return;
                            remoteDescriptionReady = true;
                            negotiationStartedAtMs = System.currentTimeMillis();
                            flushPendingRemoteCandidatesLocked();
                            applySenderBitrateCap();
                        });
                    }

                    @Override
                    public void onCreateFailure(String error) {
                    }

                    @Override
                    public void onSetFailure(String error) {
                        executor.execute(() -> emitFailure(callId, "set_remote_answer:" + error));
                    }
                }, remoteAnswer);
            } catch (Throwable err) {
                emitFailure(callId, "handle_answer_exception:" + err.getMessage());
            }
        });
    }

    public void addIceCandidate(String callId, String sdpMid, int sdpMLineIndex, String candidateSdp) {
        if (callId == null || candidateSdp == null || candidateSdp.trim().isEmpty()) return;
        executor.execute(() -> {
            if (!callId.equals(activeCallId) || peerConnection == null) return;
            try {
                IceCandidate cand = new IceCandidate(sdpMid != null ? sdpMid : "0", sdpMLineIndex, candidateSdp);
                if (remoteDescriptionReady) {
                    peerConnection.addIceCandidate(cand);
                } else {
                    pendingRemoteCandidates.add(cand);
                }
            } catch (Throwable ignored) {
            }
        });
    }

    public void setMuted(boolean muted) {
        isMuted = muted;
        executor.execute(() -> {
            try {
                if (localAudioTrack != null) {
                    localAudioTrack.setEnabled(!muted);
                }
                if (audioDeviceModule != null) {
                    audioDeviceModule.setMicrophoneMute(muted);
                }
            } catch (Throwable ignored) {
            }
        });
    }

    public void endCall(String callId) {
        executor.execute(() -> {
            if (callId != null && !callId.isEmpty() && activeCallId != null && !callId.equals(activeCallId)) {
                return;
            }
            activeCallId = null;
            failureEmitted = false;
            isMuted = false;
            teardownPeerResourcesLocked();
        });
        bridge.setVoiceCallAudioMode(false);
    }
}
