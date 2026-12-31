package com.sufra.kds;
import java.io.*; import java.nio.file.*; import java.util.*;
// Downloads a real build listed in a TSV (path, sha256, size) from base, then starts it as a trial. Prints the folder.
public class ChainTest {
    static class Mem implements LiveUpdateCore.Store { final Map<String,String> m = new HashMap<>(); public String get(String k){return m.get(k);} public void put(String k,String v){ if(v==null) m.remove(k); else m.put(k,v);} public void save(){} }
    public static void main(String[] a) throws Exception {
        LiveUpdateCore.allowPlainHttpForTests = true;
        List<LiveUpdateCore.FileEntry> files = new ArrayList<>();
        for (String line : Files.readAllLines(Paths.get(a[2]))) { String[] p = line.split("\t"); files.add(new LiveUpdateCore.FileEntry(p[0], p[1], Long.parseLong(p[2]))); }
        File root = new File(a[3]); LiveUpdateCore.deleteTree(root);
        Mem st = new Mem(), cap = new Mem(); LiveUpdateCore c = new LiveUpdateCore(root, st, cap);
        c.onLaunch("apk");
        String list = LiveUpdateCore.fetchText(a[0] + "update/manifest.json", 1 << 20);
        System.out.println("list fetched: " + (list.contains("\"id\": \"" + a[1] + "\"") ? "yes" : "NO"));
        System.out.println("download: " + c.download(a[0], a[1], files, list));
        System.out.println("next start: " + c.onLaunch("apk"));
        System.out.println("folder: " + cap.get(LiveUpdateCore.CAP_SERVER_PATH));
        System.out.println("confirmed: " + c.confirm());
    }
}
