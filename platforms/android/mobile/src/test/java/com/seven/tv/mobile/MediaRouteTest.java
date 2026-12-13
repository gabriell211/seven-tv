package com.seven.tv.mobile;

import org.junit.Test;
import static org.junit.Assert.*;

public class MediaRouteTest {
    private static final String SITE = "https://tv.example.test";
    private static final String ID = "abcd1234-1234-1234-1234-123456789abc";
    private static final String STREAM = "/api/provider/streams/" + ID + "/";
    private static final String MEDIA = "/api/provider/items/" + ID + "/media";

    @Test public void playlistIsScopedToTheCurrentStream() {
        MediaRoute route = new MediaRoute(SITE, STREAM + "index.m3u8");
        assertTrue(route.allows(SITE + STREAM + "seg-13.ts"));
        assertFalse(route.allows(SITE + STREAM + "stop"));
        assertFalse(route.allows(SITE + STREAM.replace("abcd", "dddd") + "seg-13.ts"));
        assertFalse(route.allows(SITE + ".example.org" + STREAM + "seg-1.ts"));
        assertFalse(route.allows(SITE + STREAM + "seg-3.ts?u=1"));
    }

    @Test public void directMediaPreservesAttempt() {
        String path = MEDIA + "?attempt=ab0000000000000000000000";
        MediaRoute route = new MediaRoute(SITE, path);
        assertTrue(route.allows(SITE + path));
        assertFalse(route.allows(SITE + MEDIA));
        assertFalse(route.allows(SITE + STREAM + "seg-1.ts"));
    }

    @Test(expected = IllegalArgumentException.class)
    public void rejectsForeignMedia() { new MediaRoute(SITE, "//other.host" + MEDIA); }

    @Test(expected = IllegalArgumentException.class)
    public void rejectsUnexpectedQueries() { new MediaRoute(SITE, MEDIA + "?token=1"); }
}
