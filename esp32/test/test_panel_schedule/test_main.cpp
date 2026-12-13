// Runs on the laptop: pio test -d esp32 -e native
// When the panel redraws (docs/display.md, Redraw rules), with time in seconds
// since the tap started and the clock's Unix time (0 while it isn't set).

#include <PanelSchedule.h>
#include <string.h>
#include <unity.h>

using Panel::DailySeconds;
using Panel::QuietSeconds;
using Panel::Redraw;
using Panel::Schedule;

// Unix time at the tap's start, in the tests that set the clock.
static const int64_t Start = 1765200000;
static const int32_t Hour = 60 * 60;
// A redraw takes about 22s.
static const int32_t DrawSeconds = 22;

static Schedule schedule;

void setUp()
{
    schedule = Schedule();
}

void tearDown() {}

static int64_t wallAt(int32_t now)
{
    return Start + now;
}

static void assertNothingAt(int32_t now, int64_t wall = 0)
{
    Redraw redraw = schedule.next(now, wall);
    TEST_ASSERT_FALSE(redraw.due);
}

static void assertDailyAt(int32_t now, int64_t wall = 0)
{
    Redraw redraw = schedule.next(now, wall);
    TEST_ASSERT_TRUE(redraw.due);
    TEST_ASSERT_EQUAL_STRING("daily refresh", redraw.reason);
    TEST_ASSERT_TRUE(redraw.force);
    TEST_ASSERT_TRUE(redraw.daily);
}

static void assertRedrawAt(int32_t now, const char* reason, bool force)
{
    Redraw redraw = schedule.next(now, 0);
    TEST_ASSERT_TRUE(redraw.due);
    TEST_ASSERT_EQUAL_STRING(reason, redraw.reason);
    TEST_ASSERT_EQUAL(force, redraw.force);
    TEST_ASSERT_FALSE(redraw.daily);
}

static void testRedrawsWhenAsked()
{
    assertNothingAt(10);
    schedule.request("upload", false);
    assertRedrawAt(10, "upload", false);
    assertNothingAt(11);
}

static void testAsksBeforeARedrawMakeOne()
{
    schedule.request("level", false);
    schedule.request("forced refresh", true);
    schedule.request("battery", false);
    assertRedrawAt(10, "battery", true);
    assertNothingAt(11);

    schedule.request("level", false);
    assertRedrawAt(12, "level", false);
}

static void testDailyRefreshAfterADayWithoutARefresh()
{
    assertNothingAt(DailySeconds - 1);
    assertDailyAt(DailySeconds);
}

static void testEveryRefreshStartsTheDayAgain()
{
    schedule.request("level", false);
    assertRedrawAt(1000, "level", false);
    schedule.refreshed(1000 + DrawSeconds, false);
    assertNothingAt(1000 + DrawSeconds + DailySeconds - 1);
    assertDailyAt(1000 + DrawSeconds + DailySeconds);
}

// A redraw that was asked for but skipped (the same screen) or failed isn't a
// refresh, so the day goes on.
static void testASkippedRedrawLeavesTheDay()
{
    schedule.request("boot", false);
    assertRedrawAt(5, "boot", false);
    assertDailyAt(DailySeconds);
}

static void testAFailedDailyRefreshWaitsAnotherDay()
{
    assertDailyAt(DailySeconds);
    assertNothingAt(DailySeconds + 1);
    assertNothingAt(DailySeconds * 2 - 1);
    assertDailyAt(DailySeconds * 2);
}

// The review's case: the screen last refreshed 23 hours before a restart that
// skipped its redraw. The refresh is due an hour after the start, not a day.
static void testARestartKeepsTheDay()
{
    schedule.restore(Start - 23 * Hour);
    assertNothingAt(5, wallAt(5));
    assertNothingAt(Hour - 1, wallAt(Hour - 1));
    assertDailyAt(Hour, wallAt(Hour));
}

// Restarts less than a day apart, each skipping its redraw, never put it off:
// here every 10 hours, from an hour after the last refresh.
static void testRestartsLessThanADayApartNeverPutItOff()
{
    const int64_t refreshedAt = Start;

    for (int restart = 0; restart < 2; restart++)
    {
        int64_t startWall = refreshedAt + Hour + restart * 10 * Hour;
        schedule = Schedule();
        schedule.restore(refreshedAt);
        for (int32_t now = 0; now < 10 * Hour; now += 60)
        {
            assertNothingAt(now, startWall + now);
        }
    }

    // The third start, 21 hours after the refresh: due 3 hours in.
    int64_t startWall = refreshedAt + 21 * Hour;
    schedule = Schedule();
    schedule.restore(refreshedAt);
    assertNothingAt(3 * Hour - 1, startWall + 3 * Hour - 1);
    assertDailyAt(3 * Hour, startWall + 3 * Hour);
}

static void testTheRestoredTimeWaitsForTheClock()
{
    schedule.restore(Start - 23 * Hour);
    // No clock yet: the day counts from the start meanwhile.
    assertNothingAt(Hour, 0);
    // The clock is set 2 hours in: the last refresh was 25 hours ago.
    assertDailyAt(2 * Hour, wallAt(2 * Hour));
    assertNothingAt(2 * Hour + 1, wallAt(2 * Hour + 1));
}

// After a power cut and no internet, the clock is never set.
static void testWithoutTheClockTheDayCountsFromTheStart()
{
    schedule.restore(Start - 23 * Hour);
    assertNothingAt(DailySeconds - 1, 0);
    assertDailyAt(DailySeconds, 0);
}

static void testARefreshSinceTheStartOutranksTheRestoredTime()
{
    schedule.restore(Start - 23 * Hour);
    schedule.request("upload", false);
    assertRedrawAt(100, "upload", false);
    schedule.refreshed(100 + DrawSeconds, false);

    assertNothingAt(Hour, wallAt(Hour));
    assertNothingAt(100 + DrawSeconds + DailySeconds - 1, wallAt(100 + DrawSeconds + DailySeconds - 1));
    assertDailyAt(100 + DrawSeconds + DailySeconds, wallAt(100 + DrawSeconds + DailySeconds));
}

static void testARestoredTimeAheadOfTheClockIsIgnored()
{
    schedule.restore(Start + Hour);
    assertNothingAt(10, wallAt(10));
    assertNothingAt(DailySeconds - 1, wallAt(DailySeconds - 1));
    assertDailyAt(DailySeconds, wallAt(DailySeconds));
}

static void testARefreshLongBeforeTheStartIsDueStraightAway()
{
    schedule.restore(Start - 10 * DailySeconds);
    assertDailyAt(30, wallAt(30));
    assertNothingAt(31, wallAt(31));
}

// A background change just after a daily refresh, such as the battery, waits
// until 180s after it, then shows with the latest of everything.
static void testABackgroundChangeWaitsAfterADailyRefresh()
{
    assertDailyAt(DailySeconds);
    int32_t end = DailySeconds + DrawSeconds;
    schedule.refreshed(end, true);

    schedule.request("battery", false, true);
    assertNothingAt(end + 1);
    assertNothingAt(end + QuietSeconds - 1);
    assertRedrawAt(end + QuietSeconds, "battery", false);
}

static void testBackgroundChangesWaitingMakeOne()
{
    assertDailyAt(DailySeconds);
    int32_t end = DailySeconds + DrawSeconds;
    schedule.refreshed(end, true);

    schedule.request("battery", false, true);
    schedule.request("mode warning", false, true);
    assertNothingAt(end + 10);
    assertRedrawAt(end + QuietSeconds, "mode warning", false);
    assertNothingAt(end + QuietSeconds + 1);
}

// The review's case, a pour just after a daily refresh, shows as soon as it's
// seen, as a pour always does. So does anything done in the web app.
static void testAnythingElseNeverWaits()
{
    assertDailyAt(DailySeconds);
    int32_t end = DailySeconds + DrawSeconds;
    schedule.refreshed(end, true);

    schedule.request("level", false);
    assertRedrawAt(end + 1, "level", false);
    schedule.request("forced refresh", true);
    assertRedrawAt(end + 2, "forced refresh", true);
    schedule.request("test values", false);
    assertRedrawAt(end + 3, "test values", false);
}

// A background change waiting goes with whatever can't wait.
static void testAWaitingChangeGoesWithOneThatCantWait()
{
    assertDailyAt(DailySeconds);
    int32_t end = DailySeconds + DrawSeconds;
    schedule.refreshed(end, true);

    schedule.request("battery", false, true);
    assertNothingAt(end + 10);
    schedule.request("upload", false);
    assertRedrawAt(end + 20, "upload", false);
    assertNothingAt(end + 21);

    // And one that can't wait isn't held back by a background change after it.
    schedule.request("level", false);
    schedule.request("battery", false, true);
    assertRedrawAt(end + 30, "battery", false);
}

// A daily refresh that didn't reach the panel holds nothing back.
static void testAFailedDailyRefreshHoldsNothingBack()
{
    assertDailyAt(DailySeconds);
    schedule.request("battery", false, true);
    assertRedrawAt(DailySeconds + 1, "battery", false);
}

// Only a daily refresh holds background changes back. The tap's own rules may
// redraw sooner after another redraw, such as a pour's final level about 35s
// after the first (docs/display.md, Level).
static void testOnlyADailyRefreshHoldsRedrawsBack()
{
    schedule.request("level", false);
    assertRedrawAt(100, "level", false);
    schedule.refreshed(100 + DrawSeconds, false);
    schedule.request("level", false);
    assertRedrawAt(135 + DrawSeconds, "level", false);
    schedule.refreshed(135 + DrawSeconds * 2, false);
    schedule.request("battery", false, true);
    assertRedrawAt(140 + DrawSeconds * 2, "battery", false);
}

// Four days of a tap drawing as told, with background changes just after each
// daily refresh: the daily refresh is never followed by a refresh within 180s,
// and the panel never goes more than a day without one.
static void testFourDaysNeverRefreshTooSoonAfterADailyOne()
{
    int32_t lastEnd = 0;
    bool lastDaily = false;
    int dailies = 0;
    int refreshes = 0;

    for (int32_t now = 0; now < 4 * DailySeconds;)
    {
        // Pours and the like: some on their own, some close to a daily refresh.
        int32_t sinceLast = now - lastEnd;
        if ((lastDaily && (sinceLast == 1 || sinceLast == 60 || sinceLast == 179)) ||
            (refreshes == 0 && now == 2 * Hour))
        {
            schedule.request("battery", false, true);
        }

        Redraw redraw = schedule.next(now, 0);
        if (!redraw.due)
        {
            now++;
            continue;
        }

        if (refreshes > 0 && lastDaily)
        {
            TEST_ASSERT_GREATER_OR_EQUAL_INT32(QuietSeconds, now - lastEnd);
        }
        if (refreshes > 0)
        {
            TEST_ASSERT_LESS_OR_EQUAL_INT32(DailySeconds, now - lastEnd);
        }

        now += DrawSeconds;
        schedule.refreshed(now, redraw.daily);
        lastEnd = now;
        lastDaily = redraw.daily;
        dailies += redraw.daily ? 1 : 0;
        refreshes++;
    }

    TEST_ASSERT_EQUAL_INT(3, dailies);
    TEST_ASSERT_EQUAL_INT(7, refreshes);
}

int main()
{
    UNITY_BEGIN();
    RUN_TEST(testRedrawsWhenAsked);
    RUN_TEST(testAsksBeforeARedrawMakeOne);
    RUN_TEST(testDailyRefreshAfterADayWithoutARefresh);
    RUN_TEST(testEveryRefreshStartsTheDayAgain);
    RUN_TEST(testASkippedRedrawLeavesTheDay);
    RUN_TEST(testAFailedDailyRefreshWaitsAnotherDay);
    RUN_TEST(testARestartKeepsTheDay);
    RUN_TEST(testRestartsLessThanADayApartNeverPutItOff);
    RUN_TEST(testTheRestoredTimeWaitsForTheClock);
    RUN_TEST(testWithoutTheClockTheDayCountsFromTheStart);
    RUN_TEST(testARefreshSinceTheStartOutranksTheRestoredTime);
    RUN_TEST(testARestoredTimeAheadOfTheClockIsIgnored);
    RUN_TEST(testARefreshLongBeforeTheStartIsDueStraightAway);
    RUN_TEST(testABackgroundChangeWaitsAfterADailyRefresh);
    RUN_TEST(testBackgroundChangesWaitingMakeOne);
    RUN_TEST(testAnythingElseNeverWaits);
    RUN_TEST(testAWaitingChangeGoesWithOneThatCantWait);
    RUN_TEST(testAFailedDailyRefreshHoldsNothingBack);
    RUN_TEST(testOnlyADailyRefreshHoldsRedrawsBack);
    RUN_TEST(testFourDaysNeverRefreshTooSoonAfterADailyOne);
    return UNITY_END();
}
