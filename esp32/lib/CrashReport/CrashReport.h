#pragma once

// The device log's "crash details" entry: its text, and the steps from a saved
// crash dump to the entry. It has no Arduino code, so it is tested on the laptop
// (pio test -d esp32 -e native), with every step's failures. src/DeviceLog.cpp
// does each step on the tap.
//
// When the firmware crashes, ESP-IDF saves a crash dump to the coredump
// partition before the tap restarts. At the next start the tap logs where it
// crashed, from that dump, and removes the dump only once the entry is written.

#include <stddef.h>
#include <stdint.h>
#include <string>

namespace CrashReport
{
    // The parts of a crash dump worth logging, from ESP-IDF's summary of it.
    struct Details
    {
        // The task that crashed, such as "loopTask" (the Arduino loop) or
        // "async_tcp" (the web server).
        const char* task;
        // The ID of the build that crashed, as in the boot entry: the start of
        // its ELF SHA-256. Its ELF turns the addresses into code.
        const char* firmware;
        // Xtensa's exception cause (EXCCAUSE). abort(), such as a failed check,
        // stops the firmware by writing to address 0, so it shows as writing to
        // a bad address 0x00000000. After a watchdog it can be left over from
        // before.
        uint32_t cause;
        // The memory address the crash was about (EXCVADDR), for the causes that
        // have one, such as reading from a bad address.
        uint32_t address;
        // Where it crashed, then the calls that led there.
        const uint32_t* backtrace;
        size_t depth;
        // The backtrace stopped early, as the stack couldn't be followed.
        bool corrupted;
    };

    // What the cause means, such as "read from a bad address", or nullptr for a
    // cause without a plain name.
    const char* causeName(uint32_t cause);

    // Whether the cause comes with the address it was about.
    bool causeHasAddress(uint32_t cause);

    // "task loopTask, firmware 4a963c9d, read from a bad address 0x00000000
    // (exception 28), backtrace 0x4200d1a2 0x4200e3f4"
    std::string describe(const Details& details);

    // Tells one saved dump from another: its size and the checksum stored at its
    // end, such as "5176-1a2b3c4d".
    std::string dumpId(uint32_t size, uint32_t checksum);

    // How far the tap got with a saved dump, kept in a small file between starts
    // so a restart carries on where it stopped. It names its dump, so a logged or
    // failed one left from an earlier dump never applies to a new one.
    enum class Stage
    {
        // Reading it. Found at a start, reading it stopped the tap, whichever dump
        // is there now: a crash while reading saves its own dump over it.
        Reading,
        // Reading it returned an error, failures times; with 0, not read yet.
        Failed,
        // Its entry is written; only removing it is left.
        Logged,
    };

    struct Progress
    {
        std::string dump;
        Stage stage;
        uint8_t failures;
    };

    // "5176-1a2b3c4d failed 1"
    std::string formatProgress(const Progress& progress);

    // false for text that isn't a progress record.
    bool parseProgress(const std::string& text, Progress& progress);

    // A read that keeps returning errors is given up on after this many starts:
    // a flash read can fail once, a damaged dump never reads.
    constexpr uint8_t MaxReadFailures = 3;

    // Each step on the tap. Every one can fail, and each failure leaves the dump
    // to be tried again at a later start rather than lost.
    class Device
    {
    public:
        virtual ~Device() = default;

        // The saved dump's dumpId, or "" if there is none. Cheap, without checking
        // the dump, as it runs at every start.
        virtual std::string savedDump() = 0;

        // The progress file's text: false if there is no file.
        virtual bool readProgress(std::string& text) = 0;
        virtual bool writeProgress(const std::string& text) = 0;
        // true once there's no progress file.
        virtual bool removeProgress() = 0;

        // Checks the dump and reads it: true with the entry's text (describe), or
        // false with the error.
        virtual bool readDump(std::string& details, std::string& error) = 0;

        // Records a "crash details" entry: true only once it's written to the log.
        virtual bool log(const std::string& details) = 0;

        virtual bool eraseDump() = 0;
    };

    // At the start: logs a saved dump once, then removes it. If reading a dump
    // stops the tap, the next start logs it as unreadable without reading it
    // again, so it costs one extra restart.
    void handleSavedDump(Device& device);
}
