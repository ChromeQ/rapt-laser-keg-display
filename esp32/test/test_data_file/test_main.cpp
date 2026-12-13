// Runs on the laptop: pio test -d esp32 -e native
// Writing a file that must really reach the storage (lib/DataFile), with each
// call failing.

#include <DataFile.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <unity.h>

#include <string>

static char directory[] = "/tmp/data_file_test_XXXXXX";
static std::string path;

// What each fake call did, and which one fails.
static int opens = 0;
static int writes = 0;
static int fsyncs = 0;
static int closes = 0;
static bool openFails = false;
static bool writeFails = false;
static bool writeTakesNothing = false;
static bool writeTakesOneByte = false;
static bool fsyncFails = false;
static bool closeFails = false;

static const DataFile::Calls Faulty = {
    [](const char* path, int flags, int mode)
    {
        opens++;
        return openFails ? -1 : DataFile::Posix.open(path, flags, mode);
    },
    [](int file, const void* data, size_t length) -> ssize_t
    {
        writes++;
        if (writeFails)
        {
            errno = ENOSPC;
            return -1;
        }
        if (writeTakesNothing)
        {
            return 0;
        }
        return DataFile::Posix.write(file, data, writeTakesOneByte ? 1 : length);
    },
    [](int file)
    {
        fsyncs++;
        int result = DataFile::Posix.fsync(file);
        return fsyncFails ? -1 : result;
    },
    [](int file)
    {
        closes++;
        int result = DataFile::Posix.close(file);
        return closeFails ? -1 : result;
    },
};

void setUp()
{
    opens = writes = fsyncs = closes = 0;
    openFails = writeFails = writeTakesNothing = writeTakesOneByte = false;
    fsyncFails = closeFails = false;
    remove(path.c_str());
}

void tearDown() {}

static std::string contents()
{
    FILE* file = fopen(path.c_str(), "r");
    if (!file)
    {
        return "(no file)";
    }

    std::string text;
    char buffer[64];
    size_t count;
    while ((count = fread(buffer, 1, sizeof(buffer), file)) > 0)
    {
        text.append(buffer, count);
    }
    fclose(file);

    return text;
}

static bool write(const char* text, bool append, const DataFile::Calls& calls = Faulty)
{
    return DataFile::write(path.c_str(), text, strlen(text), append, calls);
}

static void testWritesAndReplaces()
{
    TEST_ASSERT_TRUE(write("first", false, DataFile::Posix));
    TEST_ASSERT_TRUE(write("second", false, DataFile::Posix));

    TEST_ASSERT_EQUAL_STRING("second", contents().c_str());
}

static void testAppends()
{
    TEST_ASSERT_TRUE(write("one,", true));
    TEST_ASSERT_TRUE(write("two", true));

    TEST_ASSERT_EQUAL_STRING("one,two", contents().c_str());
    TEST_ASSERT_EQUAL(2, fsyncs);
    TEST_ASSERT_EQUAL(2, closes);
}

static void testCarriesOnAfterAPartWrite()
{
    writeTakesOneByte = true;

    TEST_ASSERT_TRUE(write("abc", false));

    TEST_ASSERT_EQUAL_STRING("abc", contents().c_str());
    TEST_ASSERT_EQUAL(3, writes);
}

static void testAFullStoreIsNotWritten()
{
    writeFails = true;

    TEST_ASSERT_FALSE(write("abc", false));
    // Not flushed, but closed.
    TEST_ASSERT_EQUAL(0, fsyncs);
    TEST_ASSERT_EQUAL(1, closes);
}

static void testAWriteThatTakesNothingStops()
{
    writeTakesNothing = true;

    TEST_ASSERT_FALSE(write("abc", false));
    TEST_ASSERT_EQUAL(1, writes);
    TEST_ASSERT_EQUAL(1, closes);
}

static void testAFailedFlushIsNotWritten()
{
    fsyncFails = true;

    TEST_ASSERT_FALSE(write("abc", false));
    TEST_ASSERT_EQUAL(1, closes);
}

static void testAFailedCloseIsNotWritten()
{
    closeFails = true;

    TEST_ASSERT_FALSE(write("abc", false));
}

static void testAFileThatWontOpenIsNotWritten()
{
    openFails = true;

    TEST_ASSERT_FALSE(write("abc", false));
    TEST_ASSERT_EQUAL(0, writes);
    TEST_ASSERT_EQUAL(0, closes);

    // And with the real calls, a folder that isn't there.
    TEST_ASSERT_FALSE(DataFile::write("/nonexistent-folder/file", "abc", 3, false));
}

static void testARealFullDeviceIsNotWritten()
{
    // Linux's /dev/full fails every write with ENOSPC, as a full store would.
    TEST_ASSERT_FALSE(DataFile::write("/dev/full", "abc", 3, true));
}

int main()
{
    TEST_ASSERT_NOT_NULL(mkdtemp(directory));
    path = std::string(directory) + "/file";

    UNITY_BEGIN();
    RUN_TEST(testWritesAndReplaces);
    RUN_TEST(testAppends);
    RUN_TEST(testCarriesOnAfterAPartWrite);
    RUN_TEST(testAFullStoreIsNotWritten);
    RUN_TEST(testAWriteThatTakesNothingStops);
    RUN_TEST(testAFailedFlushIsNotWritten);
    RUN_TEST(testAFailedCloseIsNotWritten);
    RUN_TEST(testAFileThatWontOpenIsNotWritten);
    RUN_TEST(testARealFullDeviceIsNotWritten);
    int result = UNITY_END();

    remove(path.c_str());
    rmdir(directory);
    return result;
}
