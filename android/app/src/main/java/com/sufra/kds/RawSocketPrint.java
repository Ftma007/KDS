package com.sufra.kds;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketTimeoutException;

/**
 * Sends ready-made printer commands to a network printer (raw TCP, port 9100).
 *
 * Star printers such as the TSP100IV send their status back as soon as the
 * connection opens. If that reply is never read, closing the connection makes
 * Android reset it, and whatever part of the job was still on its way is thrown
 * away (the printer then cuts with only the top of the docket printed). So this
 * reads and discards everything the printer sends for the whole connection,
 * finishes sending, tells the printer the job is complete (shutdownOutput), and
 * waits briefly for the printer to close its side before closing.
 *
 * Plain Java, no Android classes, so it can be tested on its own.
 */
public final class RawSocketPrint {
    private RawSocketPrint() { }

    public static final class Result {
        public final boolean ok;
        public final String stage; // "connect" (nothing reached the printer) or "write"
        public final String error;
        public final int bytes;
        Result(boolean ok, String stage, String error, int bytes) { this.ok = ok; this.stage = stage; this.error = error; this.bytes = bytes; }
    }

    /** How long to wait for the printer to close its side once everything is sent. */
    static final int CLOSE_WAIT_MS = 2000;

    public static Result send(String host, int port, byte[] bytes, int timeoutMs) {
        final Socket socket = new Socket();
        try {
            socket.connect(new InetSocketAddress(host, port), timeoutMs);
        } catch (Exception e) {
            try { socket.close(); } catch (Exception ignored) { }
            return new Result(false, "connect", message(e), 0);
        }
        Thread drain = null;
        try {
            socket.setTcpNoDelay(true);
            socket.setSoTimeout(250); // short reads, so the drain loop can notice when to stop
            final InputStream in = socket.getInputStream();
            final boolean[] stop = { false };
            drain = new Thread(() -> {
                byte[] buf = new byte[1024];
                while (true) {
                    try {
                        if (in.read(buf) == -1) return; // the printer closed its side: everything arrived
                    } catch (SocketTimeoutException t) {
                        synchronized (stop) { if (stop[0]) return; }
                    } catch (Exception e) {
                        return;
                    }
                }
            }, "printer-status-drain");
            drain.setDaemon(true);
            drain.start();

            OutputStream out = socket.getOutputStream();
            out.write(bytes);
            out.flush();
            socket.shutdownOutput(); // the job is complete; the system sends it all, then says so
            drain.join(Math.max(CLOSE_WAIT_MS, 0));
            synchronized (stop) { stop[0] = true; }
            drain.join(1000);
            return new Result(true, null, null, bytes.length);
        } catch (Exception e) {
            return new Result(false, "write", message(e), 0);
        } finally {
            try { socket.close(); } catch (Exception ignored) { }
        }
    }

    private static String message(Exception e) {
        return e.getMessage() == null ? e.toString() : e.getMessage();
    }
}
