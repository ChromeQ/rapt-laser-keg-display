// Runs on the laptop: pio test -d esp32 -e native
// The strip's redraw rules and the panel's schedule together, as the tap's loop
// joins them (esp32/src/StripManager.cpp and ImageManager.cpp), with time in
// seconds since the tap started.

#include <PanelSchedule.h>
#include <RaptLaser.h>
#include <StripTracker.h>
#include <string.h>
#include <unity.h>

using Panel::DailySeconds;
using Panel::QuietSeconds;
using Strip::Tracker;

static const uint8_t Laser1[6] = {0xCA, 0xFE, 0x00, 0x00, 0x00, 0x02};
// A redraw takes about 22s.
static const int32_t DrawSeconds = 22;

// The farthest laser distance that shows a whole percentage of a 19 L keg.
static uint16_t distanceFor(uint8_t percent)
{
    uint16_t distanceMm = 600;
    while (RaptLaser::kegLevel(distanceMm).percent < percent)
    {
        distanceMm--;
    }
    return distanceMm;
}

static RaptLaser::Reading reading(uint8_t percent, uint16_t batteryTenths = 1000)
{
    RaptLaser::Reading result = {};
    memcpy(result.address, Laser1, sizeof(result.address));
    result.hasDistance = true;
    result.distanceMm = distanceFor(percent);
    result.hasBattery = true;
    result.batteryTenthsPercent = batteryTenths;
    result.hasTemperature = true;
    result.temperatureHundredthsC = 400;
    result.mode = RaptLaser::Mode::Smart;
    return result;
}

// What the tap's loop does each pass: the strip asks for a redraw by its rules,
// and the panel draws what its schedule says, with the strip's latest values.
struct Tap
{
    Tracker tracker;
    Panel::Schedule schedule;
    bool asked = false;
    bool askedCanWait = false;
    // The last redraw: its reason, and when it finished.
    const char* drawnFor = nullptr;
    int32_t drawnAt = -1;
    Strip::Values drawn = {};

    // One pass at now. Returns when it's done, after a redraw if there was one.
    int32_t pass(int32_t now)
    {
        tracker.heard(now);
        const char* reason = tracker.redrawReason(now);
        bool canWait = tracker.changesCanWait(now);
        if (Strip::asksForRedraw(reason, canWait, asked, askedCanWait))
        {
            schedule.request(reason, false, canWait);
            asked = true;
            askedCanWait = canWait;
        }

        Panel::Redraw redraw = schedule.next(now, 0);
        if (!redraw.due)
        {
            return now;
        }

        drawn = tracker.values(now);
        now += DrawSeconds;
        schedule.refreshed(now, redraw.daily);
        tracker.shown(now, drawn);
        asked = false;
        askedCanWait = false;
        drawnFor = redraw.reason;
        drawnAt = now;
        return now;
    }
};

static Tap tap;

void setUp()
{
    tap = Tap();
}

void tearDown() {}

// Laser 1 in Smart at 84%, shown, then a day of nothing until the daily
// refresh. Returns when it finished.
static int32_t showThenRefreshDaily(uint16_t batteryTenths = 1000)
{
    tap.tracker.choose(0, true, Laser1, 1, Strip::Mode::Smart);
    tap.tracker.addReading(10, reading(84, batteryTenths));
    int32_t now = tap.pass(10);
    TEST_ASSERT_EQUAL_STRING("first reading", tap.drawnFor);

    int32_t dailyAt = now + DailySeconds;
    for (now += 60; now < dailyAt; now += 60)
    {
        tap.pass(now);
    }
    now = tap.pass(dailyAt);
    TEST_ASSERT_EQUAL_STRING("daily refresh", tap.drawnFor);
    return now;
}

// The battery is a background change: just after a daily refresh, it waits out
// the 180s.
static void testABatteryChangeWaitsAfterADailyRefresh()
{
    int32_t refreshedAt = showThenRefreshDaily(500);

    // New batteries
    tap.tracker.addReading(refreshedAt + 5, reading(84, 1000));
    tap.pass(refreshedAt + 5);
    tap.pass(refreshedAt + QuietSeconds - 1);
    TEST_ASSERT_EQUAL_INT32(refreshedAt, tap.drawnAt);

    tap.pass(refreshedAt + QuietSeconds);
    TEST_ASSERT_EQUAL_STRING("battery", tap.drawnFor);
    TEST_ASSERT_EQUAL_INT32(refreshedAt + QuietSeconds + DrawSeconds, tap.drawnAt);
    TEST_ASSERT_EQUAL_UINT8(100, tap.drawn.batteryPercent);
}

// A pour while the battery waits shows straight away, with the battery.
static void testAPourTakesAWaitingBatteryChangeWithIt()
{
    int32_t refreshedAt = showThenRefreshDaily(500);

    tap.tracker.addReading(refreshedAt + 5, reading(84, 1000));
    tap.pass(refreshedAt + 5);
    TEST_ASSERT_EQUAL_INT32(refreshedAt, tap.drawnAt);

    tap.tracker.addReading(refreshedAt + 30, reading(80, 1000));
    int32_t pouredAt = tap.pass(refreshedAt + 30);
    TEST_ASSERT_EQUAL_STRING("level", tap.drawnFor);
    TEST_ASSERT_EQUAL_INT32(refreshedAt + 30 + DrawSeconds, tap.drawnAt);
    TEST_ASSERT_EQUAL_UINT8(80, tap.drawn.percent);
    TEST_ASSERT_EQUAL_UINT8(100, tap.drawn.batteryPercent);

    // Both are shown, so nothing more.
    tap.pass(refreshedAt + QuietSeconds + 10);
    TEST_ASSERT_EQUAL_INT32(pouredAt, tap.drawnAt);
}

// An earlier review's case: just after a daily refresh, Eco is chosen for the
// same laser, then a pour. Both are shown straight away, as changes made in the
// web app never wait.
static void testAModeChangeShowsStraightAfterADailyRefresh()
{
    int32_t refreshedAt = showThenRefreshDaily();

    tap.tracker.choose(refreshedAt + 5, true, Laser1, 1, Strip::Mode::Eco);
    int32_t chosenAt = tap.pass(refreshedAt + 5);
    TEST_ASSERT_EQUAL_STRING("mode chosen", tap.drawnFor);
    TEST_ASSERT_EQUAL_INT32(refreshedAt + 5 + DrawSeconds, chosenAt);
    TEST_ASSERT_TRUE(tap.drawn.mode == Strip::Mode::Eco);

    tap.tracker.addReading(chosenAt + 5, reading(80));
    tap.pass(chosenAt + 5);
    TEST_ASSERT_EQUAL_STRING("level", tap.drawnFor);
    TEST_ASSERT_EQUAL_UINT8(80, tap.drawn.percent);
}

// A pour on its own, just after a daily refresh, shows straight away too.
static void testAPourJustAfterADailyRefreshShowsStraightAway()
{
    int32_t refreshedAt = showThenRefreshDaily();

    tap.tracker.addReading(refreshedAt + 1, reading(80));
    tap.pass(refreshedAt + 1);
    TEST_ASSERT_EQUAL_STRING("level", tap.drawnFor);
    TEST_ASSERT_EQUAL_INT32(refreshedAt + 1 + DrawSeconds, tap.drawnAt);
    TEST_ASSERT_EQUAL_UINT8(80, tap.drawn.percent);
}

int main()
{
    UNITY_BEGIN();
    RUN_TEST(testABatteryChangeWaitsAfterADailyRefresh);
    RUN_TEST(testAPourTakesAWaitingBatteryChangeWithIt);
    RUN_TEST(testAModeChangeShowsStraightAfterADailyRefresh);
    RUN_TEST(testAPourJustAfterADailyRefreshShowsStraightAway);
    return UNITY_END();
}
