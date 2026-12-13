#include "CrashReport.h"

#include <stdio.h>

namespace CrashReport
{
    const char* causeName(uint32_t cause)
    {
        // The causes a program bug usually leads to; Xtensa ISA reference,
        // "Exception Causes".
        switch (cause)
        {
            case 0:
                return "illegal instruction";
            case 2:
                return "couldn't fetch an instruction from";
            case 3:
                return "memory error at";
            case 6:
                return "divide by zero";
            case 9:
                return "misaligned memory access to";
            case 20:
                return "ran code at a bad address";
            case 28:
                return "read from a bad address";
            case 29:
                return "wrote to a bad address";
            default:
                return nullptr;
        }
    }

    bool causeHasAddress(uint32_t cause)
    {
        return cause == 2 || cause == 3 || cause == 9 || cause == 20 || cause == 28 || cause == 29;
    }

    static std::string hex(uint32_t value)
    {
        char text[11];
        snprintf(text, sizeof(text), "0x%08lx", static_cast<unsigned long>(value));

        return text;
    }

    std::string describe(const Details& details)
    {
        std::string text = "task ";
        text += details.task && details.task[0] ? details.task : "unknown";
        text += ", firmware ";
        text += details.firmware && details.firmware[0] ? details.firmware : "unknown";
        text += ", ";

        const char* name = causeName(details.cause);
        std::string causeNumber = std::to_string(details.cause);
        if (name)
        {
            text += name;
            if (causeHasAddress(details.cause))
            {
                text += " " + hex(details.address);
            }
            text += " (exception " + causeNumber + ")";
        }
        else
        {
            text += "exception " + causeNumber;
        }

        text += ", backtrace";
        if (details.depth == 0 || !details.backtrace)
        {
            text += " none";
        }
        for (size_t i = 0; details.backtrace && i < details.depth; i++)
        {
            text += " " + hex(details.backtrace[i]);
        }
        if (details.corrupted)
        {
            text += " (cut short)";
        }

        return text;
    }

    std::string dumpId(uint32_t size, uint32_t checksum)
    {
        char text[24];
        snprintf(
            text,
            sizeof(text),
            "%lu-%08lx",
            static_cast<unsigned long>(size),
            static_cast<unsigned long>(checksum)
        );

        return text;
    }

    static const char* stageName(Stage stage)
    {
        switch (stage)
        {
            case Stage::Reading:
                return "reading";
            case Stage::Failed:
                return "failed";
            case Stage::Logged:
                return "logged";
        }

        return "";
    }

    std::string formatProgress(const Progress& progress)
    {
        return progress.dump + " " + stageName(progress.stage) + " " +
            std::to_string(progress.failures);
    }

    bool parseProgress(const std::string& text, Progress& progress)
    {
        char dump[32];
        char stage[16];
        unsigned int failures = 0;
        char extra = 0;
        if (
            sscanf(text.c_str(), "%31s %15s %u %c", dump, stage, &failures, &extra) != 3 ||
            failures > 255
        )
        {
            return false;
        }

        const Stage stages[] = {Stage::Reading, Stage::Failed, Stage::Logged};
        for (Stage candidate : stages)
        {
            if (std::string(stage) == stageName(candidate))
            {
                progress = Progress{dump, candidate, static_cast<uint8_t>(failures)};
                return true;
            }
        }

        return false;
    }

    // Removes a dump whose entry is written. If that fails, the progress file
    // says so, and a later start tries again without logging it twice.
    static void removeLogged(Device& device, Progress progress)
    {
        progress.stage = Stage::Logged;
        device.writeProgress(formatProgress(progress));

        if (device.eraseDump())
        {
            device.removeProgress();
        }
    }

    void handleSavedDump(Device& device)
    {
        std::string dump = device.savedDump();
        std::string text;
        bool hasProgress = device.readProgress(text);

        if (dump.empty())
        {
            if (hasProgress)
            {
                // Left from a dump that is gone.
                device.removeProgress();
            }
            return;
        }

        Progress progress;
        bool parsed = hasProgress && parseProgress(text, progress);

        if (parsed && progress.stage == Stage::Reading)
        {
            // The last start stopped while reading a dump: it crashed, or lost
            // power. Whichever dump is there now: a crash while reading saves its
            // own dump over the one it was reading, and reading that one could
            // crash the same way. Kept until the entry is written.
            progress.dump = dump;
            if (device.log("unreadable: the tap stopped while reading them, so they were removed"))
            {
                removeLogged(device, progress);
            }
            return;
        }

        if (!parsed || progress.dump != dump)
        {
            // A dump not tried yet. Progress left from another dump (logged, or
            // failed) doesn't apply.
            progress = Progress{dump, Stage::Failed, 0};
        }

        if (progress.stage == Stage::Logged)
        {
            if (device.eraseDump())
            {
                device.removeProgress();
            }
            return;
        }

        // Read only once the progress file says so, so a read that stops the tap
        // is never tried again.
        progress.stage = Stage::Reading;
        if (!device.writeProgress(formatProgress(progress)))
        {
            return;
        }

        std::string details;
        std::string error;
        if (device.readDump(details, error))
        {
            if (device.log(details))
            {
                removeLogged(device, progress);
                return;
            }

            // Not written: read it again at the next start. This read didn't
            // stop the tap, so the progress file mustn't say it did.
            progress.stage = Stage::Failed;
            device.writeProgress(formatProgress(progress));
            return;
        }

        if (progress.failures < 255)
        {
            progress.failures++;
        }

        if (
            progress.failures >= MaxReadFailures &&
            device.log(
                "unreadable (" + error + ") at " + std::to_string(progress.failures) +
                " starts, so they were removed"
            )
        )
        {
            removeLogged(device, progress);
            return;
        }

        progress.stage = Stage::Failed;
        device.writeProgress(formatProgress(progress));
    }
}
