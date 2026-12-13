// Runs on the laptop: pio test -d esp32 -e native
// The device log's "crash details" entry (esp32/README.md, Device log).

#include <CrashReport.h>
#include <unity.h>

#include <string>
#include <vector>

using CrashReport::Details;
using CrashReport::describe;

void setUp() {}

void tearDown() {}

static const uint32_t Backtrace[] = {0x4200d1a2, 0x4200e3f4, 0x42011ab0};

static Details details(uint32_t cause, uint32_t address = 0)
{
    return Details{"loopTask", "4a963c9d", cause, address, Backtrace, 3, false};
}

static void testABadReadNamesTheAddress()
{
    TEST_ASSERT_EQUAL_STRING(
        "task loopTask, firmware 4a963c9d, read from a bad address 0x00000004 (exception 28), "
        "backtrace 0x4200d1a2 0x4200e3f4 0x42011ab0",
        describe(details(28, 4)).c_str()
    );
}

static void testEachCauseWithAnAddressShowsIt()
{
    TEST_ASSERT_EQUAL_STRING(
        "task loopTask, firmware 4a963c9d, wrote to a bad address 0x3fc00000 (exception 29), "
        "backtrace 0x4200d1a2 0x4200e3f4 0x42011ab0",
        describe(details(29, 0x3fc00000)).c_str()
    );

    const uint32_t withAddress[] = {2, 3, 9, 20, 28, 29};
    for (uint32_t cause : withAddress)
    {
        TEST_ASSERT_TRUE_MESSAGE(CrashReport::causeHasAddress(cause), "cause has an address");
        TEST_ASSERT_NOT_NULL(CrashReport::causeName(cause));
    }
}

static void testACauseWithoutAnAddressLeavesItOut()
{
    // The address register is left over from before, so it would mislead.
    TEST_ASSERT_EQUAL_STRING(
        "task loopTask, firmware 4a963c9d, divide by zero (exception 6), "
        "backtrace 0x4200d1a2 0x4200e3f4 0x42011ab0",
        describe(details(6, 0x12345678)).c_str()
    );
    TEST_ASSERT_EQUAL_STRING(
        "task loopTask, firmware 4a963c9d, illegal instruction (exception 0), "
        "backtrace 0x4200d1a2 0x4200e3f4 0x42011ab0",
        describe(details(0, 0x12345678)).c_str()
    );
}

static void testACauseWithoutANameShowsItsNumber()
{
    TEST_ASSERT_NULL(CrashReport::causeName(5));
    TEST_ASSERT_FALSE(CrashReport::causeHasAddress(5));
    TEST_ASSERT_EQUAL_STRING(
        "task loopTask, firmware 4a963c9d, exception 5, backtrace 0x4200d1a2 0x4200e3f4 0x42011ab0",
        describe(details(5, 0x12345678)).c_str()
    );
}

static void testABacktraceCutShortSaysSo()
{
    Details cut = details(28);
    cut.depth = 1;
    cut.corrupted = true;

    TEST_ASSERT_EQUAL_STRING(
        "task loopTask, firmware 4a963c9d, read from a bad address 0x00000000 (exception 28), "
        "backtrace 0x4200d1a2 (cut short)",
        describe(cut).c_str()
    );
}

static void testNoBacktraceSaysNone()
{
    Details none = details(28);
    none.depth = 0;
    TEST_ASSERT_EQUAL_STRING(
        "task loopTask, firmware 4a963c9d, read from a bad address 0x00000000 (exception 28), "
        "backtrace none",
        describe(none).c_str()
    );

    none.depth = 3;
    none.backtrace = nullptr;
    TEST_ASSERT_EQUAL_STRING(
        "task loopTask, firmware 4a963c9d, read from a bad address 0x00000000 (exception 28), "
        "backtrace none",
        describe(none).c_str()
    );
}

static void testAMissingTaskOrFirmwareSaysUnknown()
{
    Details missing = details(6);
    missing.task = "";
    missing.firmware = nullptr;

    TEST_ASSERT_EQUAL_STRING(
        "task unknown, firmware unknown, divide by zero (exception 6), "
        "backtrace 0x4200d1a2 0x4200e3f4 0x42011ab0",
        describe(missing).c_str()
    );
}

static void testAFullBacktraceShowsEveryAddress()
{
    uint32_t full[16];
    for (uint32_t i = 0; i < 16; i++)
    {
        full[i] = 0x42000000 + i;
    }
    Details deep = details(28);
    deep.backtrace = full;
    deep.depth = 16;

    std::string text = describe(deep);

    TEST_ASSERT_NOT_EQUAL(std::string::npos, text.find("backtrace 0x42000000 0x42000001"));
    TEST_ASSERT_NOT_EQUAL(std::string::npos, text.find(" 0x4200000f"));
    TEST_ASSERT_EQUAL(std::string::npos, text.find("cut short"));
}

// From a saved dump to its entry, start by start, with each step failing.

// The tap stopping partway through a step, as a crash or a power cut would.
struct Stopped
{
};

// A tap where any step can fail, keeping what each step leaves behind.
struct FakeTap : CrashReport::Device
{
    // "" while there is none.
    std::string dump;
    bool hasProgressFile = false;
    std::string progressFile;

    bool readWorks = true;
    bool readStops = false;
    // The dump a crash while reading saves over the one being read, if not "".
    std::string dumpSavedByStop;
    bool progressWrites = true;
    bool progressRemoves = true;
    bool logWorks = true;
    bool eraseWorks = true;

    int reads = 0;
    int progressWritesTried = 0;
    // The progress file as each read began.
    std::string progressAtRead;
    std::vector<std::string> logged;

    std::string savedDump() override
    {
        return dump;
    }

    bool readProgress(std::string& text) override
    {
        text = progressFile;
        return hasProgressFile;
    }

    bool writeProgress(const std::string& text) override
    {
        progressWritesTried++;
        if (!progressWrites)
        {
            return false;
        }
        progressFile = text;
        hasProgressFile = true;
        return true;
    }

    bool removeProgress() override
    {
        if (!progressRemoves)
        {
            return false;
        }
        progressFile = "";
        hasProgressFile = false;
        return true;
    }

    bool readDump(std::string& details, std::string& error) override
    {
        reads++;
        progressAtRead = progressFile;
        if (readStops)
        {
            if (!dumpSavedByStop.empty())
            {
                dump = dumpSavedByStop;
            }
            throw Stopped();
        }
        if (!readWorks)
        {
            error = "ESP_ERR_INVALID_CRC";
            return false;
        }
        details = "task loopTask, firmware 4a963c9d, divide by zero (exception 6), backtrace none";
        return true;
    }

    bool log(const std::string& details) override
    {
        if (!logWorks)
        {
            return false;
        }
        logged.push_back(details);
        return true;
    }

    bool eraseDump() override
    {
        if (!eraseWorks)
        {
            return false;
        }
        dump = "";
        return true;
    }
};

static const char* Dump = "5176-1a2b3c4d";
static const char* ReadDetails =
    "task loopTask, firmware 4a963c9d, divide by zero (exception 6), backtrace none";
static const char* StoppedWhileReading =
    "unreadable: the tap stopped while reading them, so they were removed";

// One start of the tap: false if it stopped partway.
static bool start(FakeTap& tap)
{
    try
    {
        CrashReport::handleSavedDump(tap);
        return true;
    }
    catch (const Stopped&)
    {
        return false;
    }
}

static void assertGone(FakeTap& tap)
{
    TEST_ASSERT_EQUAL_STRING("", tap.dump.c_str());
    TEST_ASSERT_FALSE(tap.hasProgressFile);
}

static void testAnOrdinaryStartWritesNothing()
{
    FakeTap tap;

    TEST_ASSERT_TRUE(start(tap));

    TEST_ASSERT_EQUAL(0, tap.reads);
    TEST_ASSERT_EQUAL(0, tap.progressWritesTried);
    TEST_ASSERT_EQUAL(0, tap.logged.size());
    TEST_ASSERT_FALSE(tap.hasProgressFile);
}

static void testADumpIsLoggedOnceThenRemoved()
{
    FakeTap tap;
    tap.dump = Dump;

    TEST_ASSERT_TRUE(start(tap));

    // It said it was reading before it read.
    TEST_ASSERT_EQUAL_STRING("5176-1a2b3c4d reading 0", tap.progressAtRead.c_str());
    TEST_ASSERT_EQUAL(1, tap.logged.size());
    TEST_ASSERT_EQUAL_STRING(ReadDetails, tap.logged[0].c_str());
    assertGone(tap);

    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(1, tap.reads);
    TEST_ASSERT_EQUAL(1, tap.logged.size());
}

static void testAReadThatStopsTheTapCostsOneRestart()
{
    FakeTap tap;
    tap.dump = Dump;
    // Reading this dump would stop the tap every time.
    tap.readStops = true;

    TEST_ASSERT_FALSE(start(tap));
    TEST_ASSERT_EQUAL_STRING(Dump, tap.dump.c_str());
    TEST_ASSERT_EQUAL_STRING("5176-1a2b3c4d reading 0", tap.progressFile.c_str());
    TEST_ASSERT_EQUAL(0, tap.logged.size());

    // The next start doesn't read it again.
    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(1, tap.reads);
    TEST_ASSERT_EQUAL(1, tap.logged.size());
    TEST_ASSERT_EQUAL_STRING(StoppedWhileReading, tap.logged[0].c_str());
    assertGone(tap);
}

static void testAReadThatStopsTheTapWithItsOwnDumpCostsOneRestart()
{
    FakeTap tap;
    tap.dump = Dump;
    // Reading any dump stops the tap, and each crash saves its own dump.
    tap.readStops = true;
    tap.dumpSavedByStop = "5304-deadbeef";

    TEST_ASSERT_FALSE(start(tap));
    TEST_ASSERT_EQUAL_STRING("5304-deadbeef", tap.dump.c_str());
    TEST_ASSERT_EQUAL_STRING("5176-1a2b3c4d reading 0", tap.progressFile.c_str());

    // The new dump isn't read: the start goes on normally.
    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(1, tap.reads);
    TEST_ASSERT_EQUAL(1, tap.logged.size());
    TEST_ASSERT_EQUAL_STRING(StoppedWhileReading, tap.logged[0].c_str());
    assertGone(tap);
}

static void testADumpStaysUntilItsEntryIsWritten()
{
    FakeTap tap;
    tap.dump = Dump;
    tap.logWorks = false;

    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL_STRING(Dump, tap.dump.c_str());
    // The read worked, so the next start mustn't think it stopped the tap.
    TEST_ASSERT_EQUAL_STRING("5176-1a2b3c4d failed 0", tap.progressFile.c_str());

    tap.logWorks = true;
    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(2, tap.reads);
    TEST_ASSERT_EQUAL(1, tap.logged.size());
    TEST_ASSERT_EQUAL_STRING(ReadDetails, tap.logged[0].c_str());
    assertGone(tap);
}

static void testAReadThatStoppedTheTapStaysUntilItsEntryIsWritten()
{
    FakeTap tap;
    tap.dump = Dump;
    tap.readStops = true;
    TEST_ASSERT_FALSE(start(tap));

    tap.logWorks = false;
    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL_STRING(Dump, tap.dump.c_str());
    TEST_ASSERT_EQUAL_STRING("5176-1a2b3c4d reading 0", tap.progressFile.c_str());

    tap.logWorks = true;
    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(1, tap.reads);
    TEST_ASSERT_EQUAL(1, tap.logged.size());
    TEST_ASSERT_EQUAL_STRING(StoppedWhileReading, tap.logged[0].c_str());
    assertGone(tap);
}

static void testAReadErrorIsTriedAgainAtTheNextStart()
{
    FakeTap tap;
    tap.dump = Dump;
    tap.readWorks = false;

    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(0, tap.logged.size());
    TEST_ASSERT_EQUAL_STRING(Dump, tap.dump.c_str());
    TEST_ASSERT_EQUAL_STRING("5176-1a2b3c4d failed 1", tap.progressFile.c_str());

    tap.readWorks = true;
    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(1, tap.logged.size());
    TEST_ASSERT_EQUAL_STRING(ReadDetails, tap.logged[0].c_str());
    assertGone(tap);
}

static void testAReadThatKeepsFailingIsGivenUpAtTheThirdStart()
{
    FakeTap tap;
    tap.dump = Dump;
    tap.readWorks = false;

    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(0, tap.logged.size());
    TEST_ASSERT_EQUAL_STRING("5176-1a2b3c4d failed 2", tap.progressFile.c_str());

    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(3, tap.reads);
    TEST_ASSERT_EQUAL(1, tap.logged.size());
    TEST_ASSERT_EQUAL_STRING(
        "unreadable (ESP_ERR_INVALID_CRC) at 3 starts, so they were removed",
        tap.logged[0].c_str()
    );
    assertGone(tap);
}

static void testGivingUpWaitsUntilItsEntryIsWritten()
{
    FakeTap tap;
    tap.dump = Dump;
    tap.readWorks = false;
    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_TRUE(start(tap));

    tap.logWorks = false;
    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL_STRING(Dump, tap.dump.c_str());
    TEST_ASSERT_EQUAL_STRING("5176-1a2b3c4d failed 3", tap.progressFile.c_str());

    tap.logWorks = true;
    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(1, tap.logged.size());
    TEST_ASSERT_EQUAL_STRING(
        "unreadable (ESP_ERR_INVALID_CRC) at 4 starts, so they were removed",
        tap.logged[0].c_str()
    );
    assertGone(tap);
}

static void testAFailedRemovalIsTriedAgainWithoutLoggingTwice()
{
    FakeTap tap;
    tap.dump = Dump;
    tap.eraseWorks = false;

    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(1, tap.logged.size());
    TEST_ASSERT_EQUAL_STRING(Dump, tap.dump.c_str());
    TEST_ASSERT_EQUAL_STRING("5176-1a2b3c4d logged 0", tap.progressFile.c_str());

    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(1, tap.reads);
    TEST_ASSERT_EQUAL(1, tap.logged.size());

    tap.eraseWorks = true;
    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(1, tap.reads);
    TEST_ASSERT_EQUAL(1, tap.logged.size());
    assertGone(tap);
}

static void testProgressLeftAfterTheDumpWentIsRemovedAtTheNextStart()
{
    FakeTap tap;
    tap.dump = Dump;
    tap.progressRemoves = false;

    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL_STRING("", tap.dump.c_str());
    TEST_ASSERT_TRUE(tap.hasProgressFile);

    tap.progressRemoves = true;
    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(1, tap.logged.size());
    assertGone(tap);
}

static void testProgressLeftFromAnotherDumpDoesntApply()
{
    // Left when removing it failed, then the tap crashed again before a start
    // without a dump could remove it.
    const char* leftBehind[] = {
        "4096-99999999 logged 0",
        "4096-99999999 failed 2",
    };

    for (const char* left : leftBehind)
    {
        FakeTap tap;
        tap.dump = Dump;
        tap.hasProgressFile = true;
        tap.progressFile = left;

        TEST_ASSERT_TRUE(start(tap));

        TEST_ASSERT_EQUAL_MESSAGE(1, tap.reads, left);
        TEST_ASSERT_EQUAL_MESSAGE(1, tap.logged.size(), left);
        TEST_ASSERT_EQUAL_STRING_MESSAGE(ReadDetails, tap.logged[0].c_str(), left);
        assertGone(tap);
    }
}

static void testReadingAlwaysCountsAsStopped()
{
    // Even naming another dump: that is how a crash while reading leaves it. (A
    // crash after two failed writes to the store could leave it too; that crash
    // is then logged as unreadable rather than risk a loop.)
    FakeTap tap;
    tap.dump = Dump;
    tap.hasProgressFile = true;
    tap.progressFile = "4096-99999999 reading 0";

    TEST_ASSERT_TRUE(start(tap));

    TEST_ASSERT_EQUAL(0, tap.reads);
    TEST_ASSERT_EQUAL(1, tap.logged.size());
    TEST_ASSERT_EQUAL_STRING(StoppedWhileReading, tap.logged[0].c_str());
    assertGone(tap);
}

static void testAFailedRemovalAfterAStopIsTriedAgainWithoutLoggingTwice()
{
    FakeTap tap;
    tap.dump = Dump;
    tap.readStops = true;
    tap.dumpSavedByStop = "5304-deadbeef";
    TEST_ASSERT_FALSE(start(tap));

    tap.eraseWorks = false;
    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL_STRING("5304-deadbeef logged 0", tap.progressFile.c_str());

    tap.eraseWorks = true;
    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(1, tap.reads);
    TEST_ASSERT_EQUAL(1, tap.logged.size());
    assertGone(tap);
}

static void testDamagedProgressCountsAsNotTried()
{
    FakeTap tap;
    tap.dump = Dump;
    tap.hasProgressFile = true;
    tap.progressFile = "\xff\xff\xff";

    TEST_ASSERT_TRUE(start(tap));

    TEST_ASSERT_EQUAL(1, tap.logged.size());
    TEST_ASSERT_EQUAL_STRING(ReadDetails, tap.logged[0].c_str());
    assertGone(tap);
}

static void testItNeverReadsWithoutTheProgressFile()
{
    FakeTap tap;
    tap.dump = Dump;
    tap.progressWrites = false;

    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(0, tap.reads);
    TEST_ASSERT_EQUAL(0, tap.logged.size());
    TEST_ASSERT_EQUAL_STRING(Dump, tap.dump.c_str());

    tap.progressWrites = true;
    TEST_ASSERT_TRUE(start(tap));
    TEST_ASSERT_EQUAL(1, tap.logged.size());
    assertGone(tap);
}

static void testProgressReadsBackAsWritten()
{
    CrashReport::Progress progress;
    const CrashReport::Stage stages[] = {
        CrashReport::Stage::Reading,
        CrashReport::Stage::Failed,
        CrashReport::Stage::Logged,
    };

    for (CrashReport::Stage stage : stages)
    {
        std::string text = CrashReport::formatProgress({Dump, stage, 2});
        TEST_ASSERT_TRUE_MESSAGE(CrashReport::parseProgress(text, progress), text.c_str());
        TEST_ASSERT_EQUAL_STRING(Dump, progress.dump.c_str());
        TEST_ASSERT_TRUE(progress.stage == stage);
        TEST_ASSERT_EQUAL(2, progress.failures);
    }

    TEST_ASSERT_EQUAL_STRING(
        "5176-1a2b3c4d failed 1",
        CrashReport::formatProgress({Dump, CrashReport::Stage::Failed, 1}).c_str()
    );
    TEST_ASSERT_TRUE(CrashReport::parseProgress("5176-1a2b3c4d failed 1\n", progress));

    const char* notProgress[] = {
        "",
        "5176-1a2b3c4d",
        "5176-1a2b3c4d failed",
        "5176-1a2b3c4d writing 0",
        "5176-1a2b3c4d failed 256",
        "5176-1a2b3c4d failed -1",
        "5176-1a2b3c4d failed 1 more",
    };
    for (const char* text : notProgress)
    {
        TEST_ASSERT_FALSE_MESSAGE(CrashReport::parseProgress(text, progress), text);
    }
}

static void testADumpIdIsItsSizeAndChecksum()
{
    TEST_ASSERT_EQUAL_STRING("5176-1a2b3c4d", CrashReport::dumpId(5176, 0x1a2b3c4d).c_str());
    TEST_ASSERT_EQUAL_STRING("65536-00000000", CrashReport::dumpId(65536, 0).c_str());
}

int main()
{
    UNITY_BEGIN();
    RUN_TEST(testABadReadNamesTheAddress);
    RUN_TEST(testEachCauseWithAnAddressShowsIt);
    RUN_TEST(testACauseWithoutAnAddressLeavesItOut);
    RUN_TEST(testACauseWithoutANameShowsItsNumber);
    RUN_TEST(testABacktraceCutShortSaysSo);
    RUN_TEST(testNoBacktraceSaysNone);
    RUN_TEST(testAMissingTaskOrFirmwareSaysUnknown);
    RUN_TEST(testAFullBacktraceShowsEveryAddress);
    RUN_TEST(testAnOrdinaryStartWritesNothing);
    RUN_TEST(testADumpIsLoggedOnceThenRemoved);
    RUN_TEST(testAReadThatStopsTheTapCostsOneRestart);
    RUN_TEST(testAReadThatStopsTheTapWithItsOwnDumpCostsOneRestart);
    RUN_TEST(testADumpStaysUntilItsEntryIsWritten);
    RUN_TEST(testAReadThatStoppedTheTapStaysUntilItsEntryIsWritten);
    RUN_TEST(testAReadErrorIsTriedAgainAtTheNextStart);
    RUN_TEST(testAReadThatKeepsFailingIsGivenUpAtTheThirdStart);
    RUN_TEST(testGivingUpWaitsUntilItsEntryIsWritten);
    RUN_TEST(testAFailedRemovalIsTriedAgainWithoutLoggingTwice);
    RUN_TEST(testProgressLeftAfterTheDumpWentIsRemovedAtTheNextStart);
    RUN_TEST(testProgressLeftFromAnotherDumpDoesntApply);
    RUN_TEST(testReadingAlwaysCountsAsStopped);
    RUN_TEST(testAFailedRemovalAfterAStopIsTriedAgainWithoutLoggingTwice);
    RUN_TEST(testDamagedProgressCountsAsNotTried);
    RUN_TEST(testItNeverReadsWithoutTheProgressFile);
    RUN_TEST(testProgressReadsBackAsWritten);
    RUN_TEST(testADumpIdIsItsSizeAndChecksum);
    return UNITY_END();
}
