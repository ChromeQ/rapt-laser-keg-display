#pragma once

#include <Arduino.h>

enum class ImageUploadError
{
	None,
	InvalidContentType,
	InvalidSize,
	OpenFailed,
	OutOfOrder,
	WriteFailed,
	ReplaceFailed,
	SaveFailed
};

struct ImageUploadState;

struct ImageUploadResult
{
	bool success;
	ImageUploadError error;
	const char* message;
};

const char* imageUploadErrorMessage(ImageUploadError error);

ImageUploadState* beginImageUpload(
	const String& contentType,
	size_t total
);

void writeImageUploadChunk(
	ImageUploadState* state,
	const uint8_t* data,
	size_t len,
	size_t index
);

// The longest description of how the web app drew a picture, or which beer it is
// (finishImageUpload): about 12 lines of text with no image.
constexpr size_t MaxImageSourceLength = 2048;

// Saves the picture and redraws, or with redraw false leaves the redraw to whatever
// else changed with it, such as the laser (docs/display.md, A picture and its laser
// together). source, if the web app drew the picture (a keg state, or lines of text
// with no image), says how, so it can draw it again for the other layout, or for a
// beer gives its library ID (docs/display.md, How the page drew it). It's kept with
// the picture, unread but for a keg state's (the strip), and goes when another
// picture replaces it. At most MaxImageSourceLength; the caller checks.
ImageUploadResult finishImageUpload(
	ImageUploadState* state,
	bool redraw = true,
	const String& source = String()
);

// The saved picture's source (finishImageUpload), or empty if there's none.
String imageSource();

// Throws the upload away, logging why.
void cancelImageUpload(
	ImageUploadState* state,
	const char* reason = "the connection closed before it finished"
);

// Reads when the panel last refreshed, from before the restart, so a restart
// doesn't put off its daily refresh. Call once storage is mounted.
void startImageManager();

// Redraws the saved image if it differs from the one on screen. The reason,
// such as "upload", goes in the device log. canWait is for the strip's
// background changes (the battery, the temperature, the warnings), which wait
// out the 180s after a daily refresh; anything else never waits for the 180s
// (docs/display.md, Redraw rules).
void requestImageUpdate(const char* reason, bool canWait = false);

void requestForcedImageUpdate();

// Removes the saved image and its source, for a factory reset. The screen keeps
// showing it.
bool clearScreenImage();

// Redraws when asked, and once a day if nothing has. Call from loop().
void processImageManager();