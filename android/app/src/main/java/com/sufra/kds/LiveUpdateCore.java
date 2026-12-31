package com.sufra.kds;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Screen updates without a new APK, using Capacitor's own "server base path":
 * the app keeps its address (https://localhost), so pairing and everything saved
 * on the screen stays. Plain Java (no Android classes) so it can be tested off-device.
 *
 *  download(): every file of a newer screens build is fetched over HTTPS and checked
 *              against its SHA-256; only a complete, checked copy is kept ("staged").
 *  onLaunch(): at the next app start, before the screens load, a staged copy becomes a
 *              "trial". If a trial was never confirmed by the previous start, it is
 *              undone and that version is never tried again.
 *  confirm():  the screens call this once they are up; the trial becomes the current copy.
 *  A new or reinstalled APK always starts again from the screens inside the APK.
 */
final class LiveUpdateCore {

    /** Key-value storage (SharedPreferences on Android). put(k, null) removes. */
    interface Store {
        String get(String key);
        void put(String key, String value);
        void save();
    }

    /** Capacitor's own setting: the folder the screens are served from ("" = inside the APK). */
    static final String CAP_SERVER_PATH = "serverBasePath";

    static final String K_APK = "apkStamp";
    static final String K_STAGED_ID = "stagedId", K_STAGED_DIR = "stagedDir";
    static final String K_TRIAL_ID = "trialId", K_TRIAL_DIR = "trialDir", K_PREVIOUS = "previousPath";
    static final String K_CURRENT_ID = "currentId", K_CURRENT_DIR = "currentDir";
    static final String K_BAD = "badIds";

    enum Launch { NONE, NEW_APK, TRIAL, UNDONE }

    static final Pattern ID = Pattern.compile("^[a-f0-9]{16,64}$");
    static final Pattern HASH = Pattern.compile("^[a-f0-9]{64}$");
    static final Pattern PATH = Pattern.compile("^[A-Za-z0-9_-][A-Za-z0-9._-]*(/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$");
    static final int MAX_FILES = 500;
    static final String MANIFEST = "update/manifest.json";   // kept in each copy, so its screens know which build they are
    static final long MAX_FILE = 30L * 1024 * 1024, MAX_TOTAL = 80L * 1024 * 1024;

    static final class FileEntry {
        final String path, sha256; final long size;
        FileEntry(String path, String sha256, long size) { this.path = path; this.sha256 = sha256; this.size = size; }
    }

    private final File root;      // folder holding downloaded copies
    private final Store store;    // our own settings
    private final Store cap;      // Capacitor's settings (CapWebViewSettings)

    LiveUpdateCore(File root, Store store, Store cap) {
        this.root = root; this.store = store; this.cap = cap;
    }

    // ------------------------------------------------------------------ start of the app

    /** Runs before the screens load. apkStamp changes whenever an APK is installed. */
    synchronized Launch onLaunch(String apkStamp) {
        if (!apkStamp.equals(store.get(K_APK))) {
            for (String k : new String[] { K_STAGED_ID, K_STAGED_DIR, K_TRIAL_ID, K_TRIAL_DIR, K_PREVIOUS, K_CURRENT_ID, K_CURRENT_DIR, K_BAD }) store.put(k, null);
            store.put(K_APK, apkStamp);
            store.save();
            cap.put(CAP_SERVER_PATH, "");
            cap.save();
            deleteAllCopiesExcept(new HashSet<String>());
            return Launch.NEW_APK;
        }
        if (store.get(K_TRIAL_ID) != null) {   // the last start tried a new copy and it never said it was fine
            undoTrial();
            return Launch.UNDONE;
        }
        String id = store.get(K_STAGED_ID), dir = store.get(K_STAGED_DIR);
        if (id != null) {
            store.put(K_STAGED_ID, null);
            store.put(K_STAGED_DIR, null);
            if (dir != null && !isBad(id) && new File(dir, "index.html").isFile()) {
                String now = cap.get(CAP_SERVER_PATH);
                store.put(K_PREVIOUS, now == null ? "" : now);
                store.put(K_TRIAL_ID, id);
                store.put(K_TRIAL_DIR, dir);
                store.save();
                cap.put(CAP_SERVER_PATH, dir);
                cap.save();
                return Launch.TRIAL;
            }
            store.save();
        }
        return Launch.NONE;
    }

    /** Back to the copy used before the trial (or the APK's own screens). Returns that folder, "" = APK. */
    synchronized String undoTrial() {
        String id = store.get(K_TRIAL_ID);
        if (id == null) return null;
        String prev = store.get(K_PREVIOUS);
        if (prev == null || (!prev.isEmpty() && !new File(prev, "index.html").isFile())) prev = "";
        Set<String> bad = badIds();
        bad.add(id);
        store.put(K_BAD, join(bad));
        store.put(K_TRIAL_ID, null);
        store.put(K_TRIAL_DIR, null);
        store.put(K_PREVIOUS, null);
        if (prev.isEmpty()) { store.put(K_CURRENT_ID, null); store.put(K_CURRENT_DIR, null); }
        store.save();
        cap.put(CAP_SERVER_PATH, prev);
        cap.save();
        return prev;
    }

    /** The screens are up. A trial becomes the current copy. Returns true when a trial was confirmed. */
    synchronized boolean confirm() {
        String id = store.get(K_TRIAL_ID), dir = store.get(K_TRIAL_DIR);
        if (id == null) return false;
        store.put(K_CURRENT_ID, id);
        store.put(K_CURRENT_DIR, dir);
        store.put(K_TRIAL_ID, null);
        store.put(K_TRIAL_DIR, null);
        store.put(K_PREVIOUS, null);
        store.save();
        Set<String> keep = new HashSet<String>();
        keep.add(id);
        if (store.get(K_STAGED_ID) != null) keep.add(store.get(K_STAGED_ID));
        deleteAllCopiesExcept(keep);
        return true;
    }

    synchronized boolean trialPending() { return store.get(K_TRIAL_ID) != null; }

    /** Id of the screens copy in use: a trial, the current copy, or null for the APK's own screens. */
    synchronized String runningId() {
        String t = store.get(K_TRIAL_ID);
        return t != null ? t : store.get(K_CURRENT_ID);
    }

    synchronized String stagedId() { return store.get(K_STAGED_ID); }

    synchronized boolean isBad(String id) { return badIds().contains(id); }

    // ------------------------------------------------------------------ download

    static String checkId(String id) {
        if (id == null || !ID.matcher(id).matches()) throw new IllegalArgumentException("Bad update id.");
        return id;
    }

    static List<FileEntry> checkFiles(List<FileEntry> files) {
        if (files == null || files.isEmpty() || files.size() > MAX_FILES) throw new IllegalArgumentException("Bad file list.");
        long total = 0; boolean index = false;
        Set<String> seen = new HashSet<String>();
        for (FileEntry f : files) {
            if (f.path == null || !PATH.matcher(f.path).matches() || f.path.contains("..")) throw new IllegalArgumentException("Bad file name: " + f.path);
            if (f.sha256 == null || !HASH.matcher(f.sha256).matches()) throw new IllegalArgumentException("Bad checksum for " + f.path);
            if (f.size < 0 || f.size > MAX_FILE) throw new IllegalArgumentException("Bad size for " + f.path);
            if (!seen.add(f.path)) throw new IllegalArgumentException("Listed twice: " + f.path);
            if (f.path.equals(MANIFEST)) throw new IllegalArgumentException("The update list cannot list itself.");
            total += f.size;
            if (f.path.equals("index.html")) index = true;
        }
        if (total > MAX_TOTAL) throw new IllegalArgumentException("Update too large.");
        if (!index) throw new IllegalArgumentException("No index.html in the update.");
        return files;
    }

    /**
     * Downloads and checks every file, saves the update list (manifestText) beside them, then keeps
     * the copy for the next start. Returns "staged" or "already". Throws on any problem; nothing is kept then.
     */
    String download(String baseUrl, String id, List<FileEntry> files, String manifestText) throws IOException {
        checkId(id);
        checkFiles(files);
        if (manifestText == null || manifestText.length() > 1024 * 1024 || !manifestText.contains(id)) throw new IllegalArgumentException("The update list does not match this update.");
        if (baseUrl == null || !okUrl(baseUrl) || !baseUrl.endsWith("/")) throw new IllegalArgumentException("The update address must be https and end with /.");
        synchronized (this) {
            if (isBad(id)) throw new IllegalArgumentException("This version did not start before; it is not tried again.");
            if (id.equals(store.get(K_CURRENT_ID)) || id.equals(store.get(K_TRIAL_ID)) || id.equals(store.get(K_STAGED_ID))) return "already";
        }
        if (!root.isDirectory() && !root.mkdirs()) throw new IOException("Cannot make the update folder.");
        File part = new File(root, id + ".part");
        downloading = part.getName();
        deleteTree(part);
        if (!part.mkdirs()) throw new IOException("Cannot make " + part);
        String partCanon = part.getCanonicalPath() + File.separator;
        try {
            for (FileEntry f : files) {
                File out = new File(part, f.path);
                if (!out.getCanonicalPath().startsWith(partCanon)) throw new IOException("Bad file name: " + f.path);
                File parent = out.getParentFile();
                if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IOException("Cannot make " + parent);
                fetchToFile(baseUrl + encodePath(f.path), out, f.size, f.sha256);
            }
            File list = new File(part, MANIFEST);
            if (!list.getParentFile().isDirectory() && !list.getParentFile().mkdirs()) throw new IOException("Cannot make " + list.getParentFile());
            OutputStream lo = new FileOutputStream(list);
            try { lo.write(manifestText.getBytes("UTF-8")); } finally { lo.close(); }
            File done = new File(root, id);
            synchronized (this) {
                deleteTree(done);
                if (!part.renameTo(done)) throw new IOException("Cannot finish the update folder.");
                store.put(K_STAGED_ID, id);
                store.put(K_STAGED_DIR, done.getAbsolutePath());
                store.save();
                Set<String> keep = new HashSet<String>();
                keep.add(id);
                if (store.get(K_CURRENT_ID) != null) keep.add(store.get(K_CURRENT_ID));
                if (store.get(K_TRIAL_ID) != null) keep.add(store.get(K_TRIAL_ID));
                String prev = store.get(K_PREVIOUS);
                if (prev != null && !prev.isEmpty()) keep.add(new File(prev).getName());
                deleteAllCopiesExcept(keep);
            }
            return "staged";
        } catch (IOException | RuntimeException e) {
            deleteTree(part);
            throw e;
        } finally {
            downloading = null;
        }
    }

    /** Small text download (the update list). */
    static String fetchText(String url, int maxBytes) throws IOException {
        if (url == null || !okUrl(url)) throw new IllegalArgumentException("The update address must be https.");
        HttpURLConnection c = open(url);
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode() + " for " + url);
            InputStream in = c.getInputStream();
            byte[] buf = new byte[8192];
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > maxBytes) throw new IOException("Update list too large.");
            }
            return new String(out.toByteArray(), "UTF-8");
        } finally {
            c.disconnect();
        }
    }

    // ------------------------------------------------------------------ helpers

    static boolean allowPlainHttpForTests = false;
    private volatile String downloading = null;   // folder being filled; never cleaned up meanwhile

    static boolean okUrl(String url) {
        return url.startsWith("https://") || (allowPlainHttpForTests && url.startsWith("http://127.0.0.1"));
    }

    private static HttpURLConnection open(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setUseCaches(false);
        c.setInstanceFollowRedirects(false);
        c.setRequestProperty("Cache-Control", "no-cache");
        return c;
    }

    private static void fetchToFile(String url, File out, long size, String sha256) throws IOException {
        if (!okUrl(url)) throw new IOException("Not https: " + url);
        HttpURLConnection c = open(url);
        try {
            int code = c.getResponseCode();
            if (code != 200) throw new IOException("HTTP " + code + " for " + url);
            MessageDigest md;
            try { md = MessageDigest.getInstance("SHA-256"); } catch (Exception e) { throw new IOException(e); }
            long got = 0;
            InputStream in = c.getInputStream();
            OutputStream os = new FileOutputStream(out);
            try {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) {
                    got += n;
                    if (got > size) throw new IOException("Too long: " + url);
                    md.update(buf, 0, n);
                    os.write(buf, 0, n);
                }
            } finally {
                os.close();
            }
            if (got != size) throw new IOException("Wrong size for " + url + ": " + got + " not " + size);
            if (!hex(md.digest()).equals(sha256)) throw new IOException("Checksum does not match for " + url);
        } finally {
            c.disconnect();
        }
    }

    static String encodePath(String path) throws IOException {
        StringBuilder sb = new StringBuilder();
        for (String seg : path.split("/")) {
            if (sb.length() > 0) sb.append('/');
            sb.append(URLEncoder.encode(seg, "UTF-8").replace("+", "%20"));
        }
        return sb.toString();
    }

    private static final char[] HEX = "0123456789abcdef".toCharArray();

    static String hex(byte[] b) {
        char[] out = new char[b.length * 2];
        for (int i = 0; i < b.length; i++) { out[i * 2] = HEX[(b[i] >> 4) & 0xf]; out[i * 2 + 1] = HEX[b[i] & 0xf]; }
        return new String(out);
    }

    private Set<String> badIds() {
        Set<String> s = new HashSet<String>();
        String v = store.get(K_BAD);
        if (v != null) for (String p : v.split(",")) if (!p.isEmpty()) s.add(p);
        return s;
    }

    private static String join(Set<String> s) {
        StringBuilder sb = new StringBuilder();
        for (String p : s) { if (sb.length() > 0) sb.append(','); sb.append(p); }
        return sb.toString();
    }

    /** Removes downloaded copies (and leftovers) not in keep. Never touches anything outside root. */
    private void deleteAllCopiesExcept(Set<String> keep) {
        File[] list = root.listFiles();
        if (list == null) return;
        List<File> drop = new ArrayList<File>();
        String busy = downloading;
        for (File f : list) if (!keep.contains(f.getName()) && !f.getName().equals(busy)) drop.add(f);
        for (File f : drop) deleteTree(f);
    }

    static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        f.delete();
    }
}
