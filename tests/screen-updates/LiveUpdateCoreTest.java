package com.sufra.kds;

import com.sun.net.httpserver.HttpServer;
import java.io.*;
import java.net.InetSocketAddress;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;

public class LiveUpdateCoreTest {
    static int fails = 0;
    static void check(String n, boolean c, String d) { System.out.println((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + d)); if (!c) fails++; }
    static void check(String n, boolean c) { check(n, c, ""); }

    static class Mem implements LiveUpdateCore.Store {
        final Map<String, String> m = new HashMap<>(); final Map<String, String> pending = new HashMap<>(); final Set<String> rm = new HashSet<>();
        public String get(String k) { return m.get(k); }
        public void put(String k, String v) { if (v == null) { m.remove(k); } else m.put(k, v); }
        public void save() {}
    }
    static Map<String, byte[]> site = new HashMap<>();   // path -> body served
    static Map<String, Integer> codes = new HashMap<>();
    static volatile long slowMs = 0;
    static String sha(byte[] b) throws Exception { return LiveUpdateCore.hex(MessageDigest.getInstance("SHA-256").digest(b)); }
    static List<LiveUpdateCore.FileEntry> entries(Map<String, byte[]> files) throws Exception {
        List<LiveUpdateCore.FileEntry> l = new ArrayList<>();
        for (Map.Entry<String, byte[]> e : files.entrySet()) l.add(new LiveUpdateCore.FileEntry(e.getKey(), sha(e.getValue()), e.getValue().length));
        return l;
    }
    static Map<String, byte[]> build(String tag, int big) {
        Map<String, byte[]> f = new LinkedHashMap<>();
        f.put("index.html", ("<html>" + tag + "</html>").getBytes());
        byte[] js = new byte[big]; new Random(tag.hashCode()).nextBytes(js);
        f.put("assets/index-" + tag + ".js", js);
        f.put("assets/my-file_1.css", ("body{}" + tag).getBytes());
        return f;
    }
    static void publish(String prefix, Map<String, byte[]> files) { for (Map.Entry<String, byte[]> e : files.entrySet()) site.put(prefix + e.getKey(), e.getValue()); }
    static int dirCount(File root) { String[] l = root.list(); return l == null ? 0 : l.length; }
    static String read(File f) throws Exception { return new String(Files.readAllBytes(f.toPath())); }
    static String expectThrow(Runnable r) { try { r.run(); return null; } catch (RuntimeException e) { return e.getMessage() == null ? e.toString() : e.getMessage(); } }
    interface IO { void run() throws Exception; }
    static String threw(IO r) { try { r.run(); return null; } catch (Exception e) { return String.valueOf(e.getMessage()); } }

    public static void main(String[] a) throws Exception {
        try { run(); } catch (Throwable t) { t.printStackTrace(System.out); System.out.println("\nCRASHED"); System.exit(2); }
    }
    static void run() throws Exception {
        LiveUpdateCore.allowPlainHttpForTests = true;
        HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        s.createContext("/", ex -> {
            String p = java.net.URLDecoder.decode(ex.getRequestURI().getRawPath(), "UTF-8").substring(1);
            try { if (slowMs > 0) Thread.sleep(slowMs); } catch (InterruptedException ignored) {}
            Integer code = codes.get(p);
            if (code != null && code == 302) { ex.getResponseHeaders().add("Location", "https://evil.example/x"); ex.sendResponseHeaders(302, -1); ex.close(); return; }
            byte[] b = site.get(p);
            if (b == null) { ex.sendResponseHeaders(404, -1); ex.close(); return; }
            ex.sendResponseHeaders(200, b.length); ex.getResponseBody().write(b); ex.close();
        });
        s.setExecutor(java.util.concurrent.Executors.newFixedThreadPool(4)); s.start();
        String base = "http://127.0.0.1:" + s.getAddress().getPort() + "/";

        File root = Files.createTempDirectory("kdsup").toFile();
        Mem st = new Mem(), cap = new Mem();
        LiveUpdateCore c = new LiveUpdateCore(root, st, cap);

        System.out.println("--- first start of a new APK");
        check("new APK detected", c.onLaunch("apk1") == LiveUpdateCore.Launch.NEW_APK);
        check("screens from the APK", "".equals(cap.get(LiveUpdateCore.CAP_SERVER_PATH)));
        check("second start: nothing to do", c.onLaunch("apk1") == LiveUpdateCore.Launch.NONE);

        System.out.println("--- download a newer copy");
        Map<String, byte[]> v1 = build("v1", 300000); publish("", v1);
        String id1 = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        check("downloaded and checked", "staged".equals(c.download(base, id1, entries(v1), "{\"id\": \"" + id1 + "\"}")));
        File d1 = new File(root, id1);
        check("all files there, same bytes", Arrays.equals(Files.readAllBytes(new File(d1, "assets/index-v1.js").toPath()), v1.get("assets/index-v1.js")) && read(new File(d1, "index.html")).contains("v1") && new File(d1, "assets/my-file_1.css").isFile());
        check("the copy keeps its own update list", read(new File(d1, "update/manifest.json")).equals("{\"id\": \"" + id1 + "\"}"));
        check("no half-finished folder left", !new File(root, id1 + ".part").exists() && dirCount(root) == 1);
        check("not used until the next start", "".equals(cap.get(LiveUpdateCore.CAP_SERVER_PATH)) && c.runningId() == null);
        check("same version again: already there", "already".equals(c.download(base, id1, entries(v1), "{\"id\": \"" + id1 + "\"}")));

        System.out.println("--- next start: trial, then confirmed");
        check("next start tries it", c.onLaunch("apk1") == LiveUpdateCore.Launch.TRIAL);
        check("screens now from the new copy", d1.getAbsolutePath().equals(cap.get(LiveUpdateCore.CAP_SERVER_PATH)));
        check("confirm", c.confirm() && !c.trialPending() && id1.equals(c.runningId()));
        check("confirm again: nothing", !c.confirm());
        check("later starts keep it", c.onLaunch("apk1") == LiveUpdateCore.Launch.NONE && d1.getAbsolutePath().equals(cap.get(LiveUpdateCore.CAP_SERVER_PATH)));

        System.out.println("--- a copy that never starts is undone and never tried again");
        Map<String, byte[]> v2 = build("v2", 1000); publish("", v2);
        String id2 = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
        check("v2 staged", "staged".equals(c.download(base, id2, entries(v2), "{\"id\": \"" + id2 + "\"}")));
        check("v1 kept while v2 waits", d1.isDirectory() && new File(root, id2).isDirectory());
        check("start with v2 (trial)", c.onLaunch("apk1") == LiveUpdateCore.Launch.TRIAL && new File(root, id2).getAbsolutePath().equals(cap.get(LiveUpdateCore.CAP_SERVER_PATH)));
        check("next start without confirm: undone, back to v1", c.onLaunch("apk1") == LiveUpdateCore.Launch.UNDONE && d1.getAbsolutePath().equals(cap.get(LiveUpdateCore.CAP_SERVER_PATH)) && id1.equals(c.runningId()));
        check("v2 marked as failed", c.isBad(id2));
        String why = threw(() -> c.download(base, id2, entries(v2), "{\"id\": \"" + id2 + "\"}"));
        check("v2 is not downloaded again", why != null && why.contains("not tried again"), String.valueOf(why));
        check("start after that: still v1", c.onLaunch("apk1") == LiveUpdateCore.Launch.NONE && d1.getAbsolutePath().equals(cap.get(LiveUpdateCore.CAP_SERVER_PATH)));

        System.out.println("--- watchdog undo while open");
        Map<String, byte[]> v3 = build("v3", 1000); publish("", v3);
        String id3 = "cccccccccccccccccccccccccccccccc";
        c.download(base, id3, entries(v3), "{\"id\": \"" + id3 + "\"}"); c.onLaunch("apk1");
        check("watchdog undo returns v1's folder", d1.getAbsolutePath().equals(c.undoTrial()) && d1.getAbsolutePath().equals(cap.get(LiveUpdateCore.CAP_SERVER_PATH)) && c.isBad(id3) && !c.trialPending());
        check("undo with no trial: nothing", c.undoTrial() == null);

        System.out.println("--- bad downloads keep nothing");
        int before = dirCount(root);
        Map<String, byte[]> v4 = build("v4", 5000); publish("", v4);
        List<LiveUpdateCore.FileEntry> e4 = entries(v4);
        String id4 = "dddddddddddddddddddddddddddddddd";
        site.put("assets/index-v4.js", "tampered".getBytes());
        why = threw(() -> c.download(base, id4, e4, "{\"id\": \"" + id4 + "\"}"));
        check("wrong content refused", why != null && (why.contains("Checksum") || why.contains("size")), String.valueOf(why));
        check("nothing kept after a bad download", dirCount(root) == before && c.stagedId() == null);
        byte[] good = v4.get("assets/index-v4.js"); byte[] longer = Arrays.copyOf(good, good.length + 10); site.put("assets/index-v4.js", longer);
        why = threw(() -> c.download(base, id4, e4, "{\"id\": \"" + id4 + "\"}")); check("too long refused", why != null && why.contains("Too long"), String.valueOf(why));
        site.remove("assets/index-v4.js");
        why = threw(() -> c.download(base, id4, e4, "{\"id\": \"" + id4 + "\"}")); check("missing file refused", why != null && why.contains("404"), String.valueOf(why));
        site.put("assets/index-v4.js", good); codes.put("assets/index-v4.js", 302);
        why = threw(() -> c.download(base, id4, e4, "{\"id\": \"" + id4 + "\"}")); check("redirect not followed", why != null && why.contains("302"), String.valueOf(why));
        codes.clear();
        check("after fixes it downloads", "staged".equals(c.download(base, id4, e4, "{\"id\": \"" + id4 + "\"}")));
        check("still nothing half-done", !new File(root, id4 + ".part").exists());

        System.out.println("--- unsafe lists refused before anything is fetched");
        String H = sha("x".getBytes());
        String[][] badNames = { { "../evil", "x" }, { "/etc/passwd", "x" }, { "a/../../b", "x" }, { "a\\b", "x" }, { ".hidden", "x" }, { "a//b", "x" } };
        for (String[] bn : badNames) {
            List<LiveUpdateCore.FileEntry> l = new ArrayList<>(); l.add(new LiveUpdateCore.FileEntry("index.html", H, 1)); l.add(new LiveUpdateCore.FileEntry(bn[0], H, 1));
            String w = threw(() -> c.download(base, "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", l, "{\"id\": \"" + "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" + "\"}"));
            check("refused name " + bn[0], w != null && w.contains("Bad file name"), String.valueOf(w));
        }
        List<LiveUpdateCore.FileEntry> noIndex = new ArrayList<>(); noIndex.add(new LiveUpdateCore.FileEntry("a.js", H, 1));
        List<LiveUpdateCore.FileEntry> self = new ArrayList<>(entries(v1)); self.add(new LiveUpdateCore.FileEntry("update/manifest.json", H, 1));
        check("a list that names itself refused", String.valueOf(threw(() -> c.download(base, "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", self, "{\"id\": \"" + "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" + "\"}"))).contains("cannot list itself"));
        check("a list for another update refused", String.valueOf(threw(() -> c.download(base, "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", entries(v1), "{\"id\": \"other\"}"))).contains("does not match"));
        check("no list text refused", String.valueOf(threw(() -> c.download(base, "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", entries(v1), null))).contains("does not match"));
        check("no index.html refused", String.valueOf(threw(() -> c.download(base, "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", noIndex, "{\"id\": \"" + "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" + "\"}"))).contains("index.html"));
        check("bad id refused", String.valueOf(threw(() -> c.download(base, "../x", entries(v1), "{\"id\": \"" + "../x" + "\"}"))).contains("id"));
        check("bad checksum text refused", String.valueOf(threw(() -> c.download(base, "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", Arrays.asList(new LiveUpdateCore.FileEntry("index.html", "zz", 1)), "{\"id\": \"" + "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" + "\"}"))).contains("checksum"));
        check("listed twice refused", String.valueOf(threw(() -> c.download(base, "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", Arrays.asList(new LiveUpdateCore.FileEntry("index.html", H, 1), new LiveUpdateCore.FileEntry("index.html", H, 1)), "{\"id\": \"" + "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" + "\"}"))).contains("twice"));
        LiveUpdateCore.allowPlainHttpForTests = false;
        check("plain http refused outside tests", String.valueOf(threw(() -> c.download(base, "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee", entries(v1), "{\"id\": \"" + "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" + "\"}"))).contains("https"));
        check("update list: plain http refused", String.valueOf(threw(() -> LiveUpdateCore.fetchText(base + "m.json", 1000))).contains("https"));
        LiveUpdateCore.allowPlainHttpForTests = true;
        site.put("m.json", "{\"a\":1}".getBytes());
        check("update list fetched", "{\"a\":1}".equals(LiveUpdateCore.fetchText(base + "m.json", 1000)));
        site.put("big.json", new byte[5000]);
        check("update list size limit", String.valueOf(threw(() -> LiveUpdateCore.fetchText(base + "big.json", 1000))).contains("too large"));

        System.out.println("--- a staged copy whose folder vanished is ignored");
        File d4 = new File(root, id4); LiveUpdateCore.deleteTree(d4);
        check("start: nothing tried, stays on v1", c.onLaunch("apk1") == LiveUpdateCore.Launch.NONE && d1.getAbsolutePath().equals(cap.get(LiveUpdateCore.CAP_SERVER_PATH)) && c.stagedId() == null);

        System.out.println("--- undo when the earlier copy is gone: back to the APK screens");
        Map<String, byte[]> v5 = build("v5", 1000); publish("", v5);
        String id5 = "ffffffffffffffffffffffffffffffff";
        c.download(base, id5, entries(v5), "{\"id\": \"" + id5 + "\"}"); c.onLaunch("apk1"); LiveUpdateCore.deleteTree(d1);
        check("undo goes to the APK screens", "".equals(c.undoTrial()) && "".equals(cap.get(LiveUpdateCore.CAP_SERVER_PATH)) && c.runningId() == null);

        System.out.println("--- a clean-up during a download leaves it alone");
        Map<String, byte[]> v6 = build("v6", 2000); publish("", v6);
        String id6 = "1111111111111111111111111111111a", id7 = "2222222222222222222222222222222b";
        c.download(base, id6, entries(v6), "{\"id\": \"" + id6 + "\"}"); c.onLaunch("apk1");   // v6 on trial
        Map<String, byte[]> v7 = build("v7", 2000); publish("", v7);
        slowMs = 300;
        final String[] res = new String[1];
        Thread t = new Thread(() -> { try { res[0] = c.download(base, id7, entries(v7), "{\"id\": \"" + id7 + "\"}"); } catch (Exception e) { res[0] = "ERR " + e.getMessage(); } });
        t.start(); Thread.sleep(450);
        check("confirm during the download", c.confirm());
        t.join(); slowMs = 0;
        check("download still finished", "staged".equals(res[0]), res[0]);
        check("both copies there", new File(root, id6).isDirectory() && new File(new File(root, id7), "index.html").isFile());

        System.out.println("--- installing an APK starts again from its own screens");
        check("new APK", c.onLaunch("apk2") == LiveUpdateCore.Launch.NEW_APK);
        check("APK screens, nothing waiting, no copies, failures forgotten", "".equals(cap.get(LiveUpdateCore.CAP_SERVER_PATH)) && c.stagedId() == null && c.runningId() == null && dirCount(root) == 0 && !c.isBad(id2));
        check("start after: nothing", c.onLaunch("apk2") == LiveUpdateCore.Launch.NONE);
        s.stop(0);
        System.out.println(fails == 0 ? "\nALL PASSED" : "\n" + fails + " FAILED");
        System.exit(fails == 0 ? 0 : 1);
    }
}
