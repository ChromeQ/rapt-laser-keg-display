#pragma once

// Writes a file and says whether it really reached the storage. Arduino's
// File::print can't: it returns what fwrite took into its buffer, and
// File::close drops fclose's result, so a full store looks written. It uses
// POSIX calls only, so it is tested on the laptop too (pio test -e native), with
// each call failing.

#include <stddef.h>
#include <sys/types.h>

namespace DataFile
{
    // The calls a write makes, so a test can make any of them fail.
    struct Calls
    {
        int (*open)(const char* path, int flags, int mode);
        ssize_t (*write)(int file, const void* data, size_t length);
        int (*fsync)(int file);
        int (*close)(int file);
    };

    // The system's own.
    extern const Calls Posix;

    // Writes data to the file at path (its full path, such as "/data/log/1.csv"),
    // replacing it or added to its end. true only once every byte is written,
    // flushed to the storage (fsync) and the file closed without an error.
    bool write(
        const char* path,
        const char* data,
        size_t length,
        bool append,
        const Calls& calls = Posix
    );
}
