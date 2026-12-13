#pragma once

#include <LittleFS.h>

// The "store" partition: the screen image and device log, kept apart from the
// web app files in LittleFS so filesystem uploads never erase them.
extern fs::LittleFSFS DataFS;

bool mountStorage();

// Removes a file from the data partition if it exists. Removing a missing file
// directly logs a misleading error. Returns false only if the removal failed.
bool removeDataFile(const String& path);

// Writes text to a file in the data partition, replacing it or added to its end.
// true only once it is on the flash (lib/DataFile): unlike File::print, a full
// store or a failed flush returns false.
bool writeDataFile(const String& path, const String& text, bool append);
