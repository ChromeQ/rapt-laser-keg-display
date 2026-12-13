#pragma once

#include <stdint.h>

// When the screen's panel redraws: when asked, and once a day if nothing has
// redrawn it (docs/display.md, Redraw rules). It has no Arduino code, so it is
// tested on the laptop too (pio test -e native).
namespace Panel
{
    // The panel's maker (Waveshare) asks for a refresh at least once every 24
    // hours, and at least 180s between refreshes.
    constexpr int32_t DailySeconds = 24 * 60 * 60;
    constexpr int32_t QuietSeconds = 180;

    struct Redraw
    {
        // Whether to redraw now. The rest is only set when it is.
        bool due;
        // For the device log, such as "upload" or "daily refresh".
        const char* reason;
        // Redraws even if the screen would look the same.
        bool force;
        // The daily refresh: the strip counts as shown only if it reached the
        // panel, so a reading taken for it is never lost.
        bool daily;
    };

    // Times are whole seconds since the tap started (now), and the clock's Unix
    // time (wall), which is 0 while the clock isn't set: after a power cut, until
    // the internet time arrives.
    class Schedule
    {
    public:
        // At startup: when the panel last refreshed before it, as Unix time, or 0
        // if that isn't known. It's used once the clock is set, if the panel hasn't
        // refreshed meanwhile. Without it, the day counts from the start.
        void restore(int64_t refreshedAt);

        // A redraw asked for. All the asks before the next redraw make one, with
        // the latest reason, forced if any of them was. canWait is for the strip's
        // background changes (the battery, the temperature, the warnings), which
        // may wait a little; anything else, such as a pour or what's done in the
        // web app, never waits for the 180s.
        void request(const char* reason, bool force, bool canWait = false);

        // What to redraw now, if anything. Within QuietSeconds after a daily
        // refresh, a redraw waits for them to pass if every ask for it can wait.
        // A restart forgets that. A daily refresh counts as tried once it's
        // returned, so one that fails or is skipped waits another day.
        Redraw next(int32_t now, int64_t wall);

        // The panel refreshed (not a redraw that was skipped or failed), finishing
        // at now.
        void refreshed(int32_t now, bool daily);

    private:
        bool pending = false;
        const char* pendingReason = "";
        bool pendingForce = false;
        bool pendingCanWait = false;

        // When the day started counting: the last refresh, the last daily refresh
        // tried, or the start.
        int32_t dayFrom = 0;
        // Since the start, the panel refreshed or a daily refresh was tried, so
        // the time restored from before doesn't count.
        bool dayMoved = false;
        int64_t restoredAt = 0;

        // After a daily refresh, nothing redraws until then.
        bool quiet = false;
        int32_t quietUntil = 0;
    };
}
