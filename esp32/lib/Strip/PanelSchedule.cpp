#include "PanelSchedule.h"

namespace Panel
{
    void Schedule::restore(int64_t refreshedAt)
    {
        restoredAt = refreshedAt;
    }

    void Schedule::request(const char* reason, bool force, bool canWait)
    {
        pendingCanWait = (!pending || pendingCanWait) && canWait;
        pendingForce = pendingForce || force;
        pendingReason = reason;
        pending = true;
    }

    Redraw Schedule::next(int32_t now, int64_t wall)
    {
        // The last refresh before the restart, once the clock says how long ago
        // it was. A time ahead of the clock is wrong, so the day counts from the
        // start as without one.
        if (restoredAt != 0 && wall != 0)
        {
            int64_t age = wall - restoredAt;
            if (!dayMoved && age >= 0)
            {
                dayFrom = now - static_cast<int32_t>(age < DailySeconds ? age : DailySeconds);
            }
            restoredAt = 0;
        }

        if (quiet && now - quietUntil >= 0)
        {
            quiet = false;
        }

        if (pending)
        {
            if (quiet && pendingCanWait)
            {
                return {false, nullptr, false, false};
            }

            Redraw redraw = {true, pendingReason, pendingForce, false};
            pending = false;
            pendingReason = "";
            pendingForce = false;
            pendingCanWait = false;
            return redraw;
        }

        if (now - dayFrom >= DailySeconds)
        {
            dayFrom = now;
            dayMoved = true;
            return {true, "daily refresh", true, true};
        }

        return {false, nullptr, false, false};
    }

    void Schedule::refreshed(int32_t now, bool daily)
    {
        dayFrom = now;
        dayMoved = true;

        if (daily)
        {
            quiet = true;
            quietUntil = now + QuietSeconds;
        }
    }
}
