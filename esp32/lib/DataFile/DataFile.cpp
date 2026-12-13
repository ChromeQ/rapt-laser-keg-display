#include "DataFile.h"

#include <fcntl.h>
#include <unistd.h>

namespace DataFile
{
    const Calls Posix = {
        [](const char* path, int flags, int mode)
        {
            return ::open(path, flags, mode);
        },
        [](int file, const void* data, size_t length)
        {
            return ::write(file, data, length);
        },
        [](int file)
        {
            return ::fsync(file);
        },
        [](int file)
        {
            return ::close(file);
        },
    };

    bool write(const char* path, const char* data, size_t length, bool append, const Calls& calls)
    {
        int file = calls.open(path, O_WRONLY | O_CREAT | (append ? O_APPEND : O_TRUNC), 0644);
        if (file < 0)
        {
            return false;
        }

        // A write can take part of the data, so it carries on from there.
        size_t written = 0;
        while (written < length)
        {
            ssize_t result = calls.write(file, data + written, length - written);
            if (result <= 0)
            {
                break;
            }
            written += static_cast<size_t>(result);
        }

        bool saved = written == length && calls.fsync(file) == 0;
        // Closed whatever happened, and its error counts too.
        bool closed = calls.close(file) == 0;

        return saved && closed;
    }
}
