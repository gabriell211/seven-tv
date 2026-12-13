package com.seven.tv.mobile;

import java.util.regex.Pattern;

final class MediaRoute {
    private static final String ID = "[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}";
    private static final Pattern DIRECT = Pattern.compile("/api/provider/items/" + ID + "/media(?:\\?attempt=[a-f0-9]{24})?");
    private static final Pattern PLAYLIST = Pattern.compile("/api/provider/streams/" + ID + "/index\\.m3u8");
    private final String media;
    private final Pattern segments;
    final boolean hls;

    MediaRoute(String site, String path) {
        hls = PLAYLIST.matcher(path).matches();
        if (!hls && !DIRECT.matcher(path).matches()) throw new IllegalArgumentException("Mídia inválida");
        media = site + path;
        String prefix = media.substring(0, media.lastIndexOf('/') + 1);
        segments = Pattern.compile(Pattern.quote(prefix) + "seg-[0-9]{1,15}\\.ts");
    }

    boolean allows(String url) {
        return media.equals(url) || (hls && segments.matcher(url).matches());
    }
}
