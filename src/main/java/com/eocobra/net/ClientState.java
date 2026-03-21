package com.eocobra.net;

/**
 * Client connection states (mirrors etheos's state machine).
 */
public enum ClientState {
    UNINITIALIZED,
    INITIALIZED,
    LOGGED_IN,
    PLAYING
}
