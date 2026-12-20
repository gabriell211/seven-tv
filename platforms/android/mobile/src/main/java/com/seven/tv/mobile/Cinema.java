package com.seven.tv.mobile;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.datasource.okhttp.OkHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.ui.PlayerView;
import java.io.IOException;
import java.util.concurrent.TimeUnit;
import okhttp3.OkHttpClient;

@androidx.annotation.OptIn(markerClass = androidx.media3.common.util.UnstableApi.class)
final class Cinema implements Player.Listener {
    interface Events { void send(int token, String type, long positionMs, long durationMs); }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable timeout = () -> finish("error");
    private final ExoPlayer player;
    private final FrameLayout layer;
    private final PlayerView view;
    private final View header, wave;
    private final int token;
    private final Events events;
    private boolean closed, started;
    private long lastPosition, lastDuration;

    Cinema(Activity activity, FrameLayout layer, int token, String path, String title, long start,
           boolean live, boolean hasNext, String cookie, Events events) {
        this.token = token;
        this.events = events;
        this.layer = layer;
        MediaRoute route = new MediaRoute(BuildConfig.SITE, path);
        // HLS manifests can name arbitrary URLs. Check every request before attaching a session.
        OkHttpClient network = new OkHttpClient.Builder()
            .followRedirects(false).followSslRedirects(false)
            .connectTimeout(12, TimeUnit.SECONDS).readTimeout(20, TimeUnit.SECONDS)
            .addInterceptor(chain -> {
                if (!route.allows(chain.request().url().toString())) throw new IOException("Destino inválido");
                return chain.proceed(chain.request().newBuilder().header("Cookie", cookie).build());
            }).build();
        OkHttpDataSource.Factory data = new OkHttpDataSource.Factory(network).setUserAgent("SevenTV Android");
        player = new ExoPlayer.Builder(activity)
            .setMediaSourceFactory(new DefaultMediaSourceFactory(data))
            .setSeekBackIncrementMs(10000).setSeekForwardIncrementMs(10000)
            .setAudioAttributes(AudioAttributes.DEFAULT, true).setHandleAudioBecomingNoisy(true).build();
        view = layer.findViewById(R.id.video);
        header = layer.findViewById(R.id.header);
        wave = layer.findViewById(R.id.wave);
        ((TextView)layer.findViewById(R.id.title)).setText(title);
        layer.findViewById(R.id.exit_player).setOnClickListener(v -> finish("close"));
        View next = layer.findViewById(R.id.next);
        next.setVisibility(hasNext ? View.VISIBLE : View.GONE);
        next.setOnClickListener(v -> finish("next"));
        view.setShowPreviousButton(false);
        view.setShowNextButton(false);
        view.setShowRewindButton(!live);
        view.setShowFastForwardButton(!live);
        view.setControllerVisibilityListener((PlayerView.ControllerVisibilityListener) visibility -> {
            if (wave.getVisibility() != View.VISIBLE) header.setVisibility(visibility);
        });
        view.setPlayer(player);
        player.addListener(this);
        MediaItem item = new MediaItem.Builder().setUri(BuildConfig.SITE + path)
            .setMimeType(route.hls ? MimeTypes.APPLICATION_M3U8 : MimeTypes.VIDEO_MP4).build();
        if (live) player.setMediaItem(item);
        else player.setMediaItem(item, route.hls ? 0 : start);
        player.prepare();
        handler.postDelayed(this::tick, 10000);
    }

    void play() { if (!closed) player.play(); }

    void pause() {
        if (closed) return;
        player.pause();
        notifyEvent("progress");
    }

    private void tick() {
        if (closed) return;
        if (player.isPlaying()) notifyEvent("progress");
        handler.postDelayed(this::tick, 10000);
    }

    private void notifyEvent(String type) {
        if (started && player.getDuration() != C.TIME_UNSET && player.getDuration() > 0) {
            lastDuration = player.getDuration();
            lastPosition = Math.min(lastDuration, Math.max(player.getCurrentPosition(), 0));
        }
        events.send(token, type, lastPosition, lastDuration);
    }

    @Override public void onIsPlayingChanged(boolean playing) {
        if (closed) return;
        layer.setKeepScreenOn(playing);
        if (playing && !started) started = true;
    }

    @Override public void onPlayWhenReadyChanged(boolean ready, int reason) {
        if (closed) return;
        if (!ready && started) notifyEvent("progress");
        updateLoader();
    }

    @Override public void onPositionDiscontinuity(Player.PositionInfo oldPosition,
            Player.PositionInfo newPosition, int reason) {
        if (!closed && started && reason == Player.DISCONTINUITY_REASON_SEEK) notifyEvent("progress");
    }

    @Override public void onPlaybackStateChanged(int state) {
        if (closed) return;
        if (state == Player.STATE_ENDED) finish(started ? "ended" : "error");
        else updateLoader();
    }

    private void updateLoader() {
        handler.removeCallbacks(timeout);
        boolean busy = player.getPlaybackState() == Player.STATE_BUFFERING && player.getPlayWhenReady();
        wave.setVisibility(busy ? View.VISIBLE : View.GONE);
        if (busy) {
            header.setVisibility(View.VISIBLE);
            view.hideController();
            handler.postDelayed(timeout, 30000);
        } else if (player.getPlaybackState() == Player.STATE_READY) {
            view.showController();
        }
    }

    @Override public void onPlayerError(PlaybackException error) {
        int code = error.errorCode;
        finish(code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED ||
            code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT ? "network" : "error");
    }

    void finish(String type) {
        if (closed) return;
        closed = true;
        handler.removeCallbacksAndMessages(null);
        player.removeListener(this);
        layer.setKeepScreenOn(false);
        notifyEvent(type);
        view.setPlayer(null);
        player.release();
    }
}
