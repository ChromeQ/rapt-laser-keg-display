#include "Storage.h"

#include <DataFile.h>

fs::LittleFSFS DataFS;

// Where the data partition's files are, for POSIX calls.
static const char* dataMountPoint = "/data";

bool mountStorage()
{
    Serial.println("Mounting web app filesystem...");
    bool webMounted = LittleFS.begin();
    if (!webMounted)
    {
        Serial.println("Web app filesystem mount failed");
    }

    // Formats the store partition the first time, after a full erase.
    Serial.println("Mounting data filesystem...");
    bool dataMounted = DataFS.begin(true, dataMountPoint, 10, "store");
    if (!dataMounted)
    {
        Serial.println("Data filesystem mount failed");
    }

    return webMounted && dataMounted;
}

bool removeDataFile(const String& path)
{
    return !DataFS.exists(path) || DataFS.remove(path);
}

bool writeDataFile(const String& path, const String& text, bool append)
{
    String fullPath = String(dataMountPoint) + path;

    return DataFile::write(fullPath.c_str(), text.c_str(), text.length(), append);
}
