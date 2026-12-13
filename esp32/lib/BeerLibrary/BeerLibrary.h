#pragma once

// The beer library's rules, apart from the files, so they can be tested on the
// laptop: pio test -d esp32 -e native. src/LibraryManager.cpp keeps the files.
//
// Each beer is the web app's 400 x 400 picture as a JPEG, with a small thumbnail.
// Its ID is the JPEG's CRC-32 as 8 lowercase hex digits, so the same picture has
// the same ID on every tap and the web app can show each beer once.

#include <stddef.h>
#include <stdint.h>
#include <string>
#include <vector>

namespace BeerLibrary
{
    // Beers per tap. When full, the web app asks which to remove; nothing is ever
    // removed automatically.
    constexpr size_t Capacity = 30;
    constexpr size_t MaxImageBytes = 70 * 1024;
    constexpr size_t MaxThumbnailBytes = 16 * 1024;
    // Beers removed in one request. Removing one takes about 0.15s, and the web
    // server's task restarts the tap if a request holds it for 5s, so the web
    // app sends more in batches.
    constexpr size_t MaxRemovedAtOnce = 10;

    // "1a2b3c4d" for a CRC-32 of 0x1A2B3C4D.
    std::string idFor(uint32_t crc);

    // Exactly 8 lowercase hex digits.
    bool isId(const std::string& text);

    // The IDs in a comma-separated list, such as "1a2b3c4d,5e6f7a8b", each once
    // and in order. Anything that isn't an ID is left out.
    std::vector<std::string> parseIds(const std::string& list);

    enum class FileKind
    {
        None,
        Image,
        Thumbnail,
        Lines,
    };

    // A beer's file name, "<id>.jpg", "<id>.thumb.jpg" or "<id>.lines", and its
    // ID. None for any other name, such as a half-uploaded file's.
    FileKind fileKind(const std::string& name, std::string& id);

    // Every JPEG starts with these bytes.
    bool isJpegStart(const uint8_t* data, size_t length);

    // A beer, when it was last shown on this tap, in seconds since 1970, or 0 if
    // the clock wasn't set then, and its name, or "" if it has none. lines isn't
    // in the index: it's whether the beer has a lines file, false when left out.
    struct Shown
    {
        std::string id;
        int64_t seconds;
        std::string name;
        bool lines;
    };

    // Last shown first; those shown before the clock was set last, by ID.
    void sortByShown(std::vector<Shown>& beers);

    // A beer's name is at most this many characters, for the web app's grid and
    // for saying.
    constexpr size_t MaxNameCharacters = 40;

    // The name to keep: spaces trimmed from either end, and each run of them made
    // one. False, leaving name as it was, if the text breaks the rules: over
    // MaxNameCharacters characters, not UTF-8, or with a control character (a
    // line break would split the index's line). "" is no name.
    bool tidyName(const std::string& text, std::string& name);

    // A beer's lines of text, drawn over its picture but never part of it (so
    // never part of its ID), are the web app's JSON, kept unread in <id>.lines.
    // Its rules for the tap: at most MaxLinesBytes, a JSON array ("[" to "]",
    // strictly JSON, though what's in it is left unread), UTF-8, and on one
    // line, with no control characters (JSON escapes them). "[]" is no lines.
    constexpr size_t MaxLinesBytes = 4096;
    bool isLinesText(const std::string& text);

    // The index file, one "<id> <seconds>" line per beer, with " <name>" after it
    // for a named beer, so the tap can list its beers without opening every
    // file: LittleFS is slow with many files in a folder. parseIndex skips any
    // line it can't read, and a name that breaks the rules.
    std::string formatIndex(const std::vector<Shown>& beers);
    std::vector<Shown> parseIndex(const std::string& text);

    // Whether a page at this origin, such as "http://davbar-tap2.local", may read
    // and remove beers: another tap's page, or the web app's dev server. True for
    // http pages at .local names, localhost and private network addresses (10.x,
    // 172.16-31.x, 192.168.x and 127.x).
    bool isLocalOrigin(const std::string& origin);

    // Whether a page that came through the home's proxy, such as
    // "https://<home name>:2724" from outside the house, may read and remove
    // beers: another tap's page, at the name this request was sent to
    // (requestHost, the Host header the proxy passes on, such as
    // "<home name>:2725") and at one of the taps' remote ports (remotePort in
    // their profiles). Only https, as the proxy asks for a login.
    bool isRemoteTapOrigin(
        const std::string& origin,
        const std::string& requestHost,
        const std::vector<int>& tapPorts);
}
