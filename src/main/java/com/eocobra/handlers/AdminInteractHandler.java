package com.eocobra.handlers;
import com.eocobra.net.*; import com.eocobra.utils.*; import dev.cirras.data.*; import dev.cirras.protocol.net.*;
import java.util.*;
public final class AdminInteractHandler {
    private AdminInteractHandler() {}
    public static void register(PacketHandler h) {
        // Stub — will be populated with handler registrations
    }
    static int n(Map<String,Object> m, String k) { Object v=m.get(k); return v instanceof Number nn?nn.intValue():0; }
    static String s(Map<String,Object> m, String k) { Object v=m.get(k); return v!=null?v.toString():""; }
    static long l(Map<String,Object> m, String k) { Object v=m.get(k); return v instanceof Number nn?nn.longValue():0; }
}
