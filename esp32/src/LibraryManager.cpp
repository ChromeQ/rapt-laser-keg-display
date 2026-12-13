#include "LibraryManager.h"

#include <BeerLibrary.h>
#include <algorithm>
#include <dirent.h>
#include <esp_crc.h>
#include <new>
#include <string.h>
#include <time.h>
#include <vector>

#include "DeviceConfig.h"
#include "DeviceLog.h"
#include "Storage.h"

using BeerLibrary::FileKind;
using BeerLibrary::Shown;

static const char* folder = "/library";
// The same folder for the C library's functions: DataFS is mounted at /data.
static const char* mountedFolder = "/data/library";
static const char* imageUploadPath = "/library/upload.jpg";
static const char* thumbnailUploadPath = "/library/upload.thumb.jpg";
static const char* linesUploadPath = "/library/upload.lines";
static const char* indexPath = "/library/index.txt";
static const char* newIndexPath = "/library/index.new";

// Left free beyond an upload, for LittleFS's own use and the log.
static const size_t spareBytes = 64 * 1024;

// Before this (2021), the clock hasn't been set from the internet.
static const time_t clockSetAfter = 1609459200;

// Every beer on this tap, last shown first. Kept in memory so listing never
// opens a file, as LittleFS is slow with many files in a folder; index.txt
// keeps the times over a restart. After startLibrary(), only the web server's
// task uses it.
static std::vector<Shown> beers;

static String pathFor(const std::string& name)
{
    return String(folder) + "/" + name.c_str();
}

static String imagePath(const std::string& id)
{
    return pathFor(id + ".jpg");
}

static String thumbnailPath(const std::string& id)
{
    return pathFor(id + ".thumb.jpg");
}

static String linesPath(const std::string& id)
{
    return pathFor(id + ".lines");
}

static std::vector<Shown>::iterator findBeer(const std::string& id)
{
    return std::find_if(
        beers.begin(),
        beers.end(),
        [&id](const Shown& beer) { return beer.id == id; }
    );
}

// Writes the index whole, then swaps it in, so a power cut leaves the old one.
static void saveIndex()
{
    std::string text = BeerLibrary::formatIndex(beers);
    File file = DataFS.open(newIndexPath, "w");
    if (!file)
    {
        return;
    }

    bool written = file.write(reinterpret_cast<const uint8_t*>(text.data()), text.size()) == text.size();
    file.close();

    if (!written || !DataFS.rename(newIndexPath, indexPath))
    {
        removeDataFile(newIndexPath);
        logEvent("beer library", "unable to save its index");
    }
}

// A name ("" for none) fills in a missing one, but never replaces one: renaming
// is POST /library/name's alone, so a beer sent again keeps the name it was given.
static void markShown(const std::string& id, const std::string& name)
{
    time_t now = time(nullptr);
    int64_t seconds = now >= clockSetAfter ? static_cast<int64_t>(now) : 0;

    auto beer = findBeer(id);
    if (beer != beers.end())
    {
        beer->seconds = seconds;
        if (beer->name.empty())
        {
            beer->name = name;
        }
    }
    else
    {
        beers.push_back({ id, seconds, name });
    }

    BeerLibrary::sortByShown(beers);
    saveIndex();
}

// The names of the files in the library's folder, without opening them.
static std::vector<std::string> fileNames()
{
    std::vector<std::string> names;
    DIR* directory = opendir(mountedFolder);

    if (directory)
    {
        for (struct dirent* entry = readdir(directory); entry; entry = readdir(directory))
        {
            names.push_back(entry->d_name);
        }
        closedir(directory);
    }

    return names;
}

static void sendJson(AsyncWebServerRequest* request, int code, const JsonDocument& doc)
{
    String payload;
    serializeJson(doc, payload);

    AsyncWebServerResponse* response = request->beginResponse(code, "application/json", payload);
    response->addHeader("Cache-Control", "no-store");
    request->send(response);
}

// Every tap's port on the home's proxy (remotePort in config/tap-N.json)
static const std::vector<int> tapRemotePorts(
    std::begin(DeviceConfig::TapRemotePorts),
    std::end(DeviceConfig::TapRemotePorts));

void allowTapPages(AsyncWebServerRequest* request, ArMiddlewareNext next)
{
    next();

    AsyncWebServerResponse* response = request->getResponse();
    if (!response)
    {
        return;
    }

    // The answer depends on the asking page, so a browser mustn't reuse one
    // page's copy for another.
    response->addHeader("Vary", "Origin");

    if (request->hasHeader("Origin"))
    {
        const String& origin = request->header("Origin");
        if (BeerLibrary::isLocalOrigin(origin.c_str()))
        {
            response->addHeader("Access-Control-Allow-Origin", origin);
        }
        else if (BeerLibrary::isRemoteTapOrigin(
            origin.c_str(), request->host().c_str(), tapRemotePorts))
        {
            // That page sends the proxy's login with its request, so the browser
            // needs this too before it lets the page read the answer.
            response->addHeader("Access-Control-Allow-Origin", origin);
            response->addHeader("Access-Control-Allow-Credentials", "true");
        }
    }
}

static void handleList(AsyncWebServerRequest* request)
{
    JsonDocument doc;
    doc["capacity"] = BeerLibrary::Capacity;
    JsonArray list = doc["beers"].to<JsonArray>();

    for (const Shown& beer : beers)
    {
        JsonObject item = list.add<JsonObject>();
        item["id"] = beer.id;

        if (beer.name.empty())
        {
            item["name"] = nullptr;
        }
        else
        {
            item["name"] = beer.name;
        }

        item["lines"] = beer.lines;

        if (beer.seconds)
        {
            time_t shownAt = static_cast<time_t>(beer.seconds);
            struct tm utc;
            char text[21];
            gmtime_r(&shownAt, &utc);
            strftime(text, sizeof(text), "%Y-%m-%dT%H:%M:%SZ", &utc);
            item["shownAt"] = text;
        }
        else
        {
            item["shownAt"] = nullptr;
        }
    }

    sendJson(request, 200, doc);
}

static void handleFile(AsyncWebServerRequest* request)
{
    std::string name = request->url().substring(strlen("/library/")).c_str();
    std::string id;
    String path = pathFor(name);

    // Unknown beers are turned away without looking in storage, which is slow
    // with many files in a folder. A known beer's file is opened straight away,
    // and the response answers 404 itself if it has gone.
    FileKind kind = BeerLibrary::fileKind(name, id);
    auto beer = kind == FileKind::None ? beers.end() : findBeer(id);
    if (beer == beers.end() || (kind == FileKind::Lines && !beer->lines))
    {
        request->send(404, "text/plain", "Not found");
        return;
    }

    if (kind == FileKind::Lines)
    {
        // A beer's lines change whenever it's shown with others.
        AsyncWebServerResponse* response = request->beginResponse(DataFS, path, "application/json");
        response->addHeader("Cache-Control", "no-store");
        request->send(response);
        return;
    }

    AsyncWebServerResponse* response = request->beginResponse(DataFS, path, "image/jpeg");
    // A beer's ID is its picture's checksum, so its pictures never change.
    response->addHeader("Cache-Control", "max-age=31536000, immutable");
    request->send(response);
}

static void handleRemove(AsyncWebServerRequest* request)
{
    std::vector<std::string> ids = BeerLibrary::parseIds(request->arg("ids").c_str());
    JsonDocument doc;

    if (ids.empty() || ids.size() > BeerLibrary::MaxRemovedAtOnce)
    {
        doc["success"] = false;
        doc["message"] = ids.empty()
            ? "Choose the beers to remove."
            : "Remove at most 10 beers at a time.";
        sendJson(request, 400, doc);
        return;
    }

    size_t removed = 0;
    bool failed = false;
    String removedIds;

    for (const std::string& id : ids)
    {
        auto beer = findBeer(id);
        if (beer == beers.end())
        {
            continue;
        }

        // The picture first: without it, a beer is gone even if its thumbnail
        // stays behind.
        if (!removeDataFile(imagePath(id)))
        {
            failed = true;
            continue;
        }

        removeDataFile(thumbnailPath(id));
        if (beer->lines)
        {
            removeDataFile(linesPath(id));
        }
        beers.erase(beer);
        removed++;
        removedIds += (removedIds.isEmpty() ? "" : ", ") + String(id.c_str());
    }

    if (removed > 0)
    {
        saveIndex();
        logEventNow("beers removed", removedIds);
    }

    doc["success"] = !failed;
    doc["removed"] = removed;
    doc["count"] = beers.size();
    doc["capacity"] = BeerLibrary::Capacity;
    if (failed)
    {
        doc["message"] = "Some beers couldn't be removed. Try again.";
    }
    sendJson(request, failed ? 500 : 200, doc);
}

static const char* nameRules = "A beer's name must be at most 40 characters, on one line.";

// Names a beer, or with an empty name, takes its name away. Form fields id and
// name.
static void handleName(AsyncWebServerRequest* request)
{
    const AsyncWebParameter* idField = request->getParam("id", true);
    const AsyncWebParameter* nameField = request->getParam("name", true);
    std::string id = idField ? idField->value().c_str() : "";
    std::string name;
    JsonDocument doc;

    if (!BeerLibrary::isId(id) || !nameField)
    {
        doc["success"] = false;
        doc["message"] = "Send the beer's id and its name.";
        sendJson(request, 400, doc);
        return;
    }

    if (!BeerLibrary::tidyName(nameField->value().c_str(), name))
    {
        doc["success"] = false;
        doc["message"] = nameRules;
        sendJson(request, 400, doc);
        return;
    }

    auto beer = findBeer(id);
    if (beer == beers.end())
    {
        doc["success"] = false;
        doc["message"] = "This tap doesn't have that beer.";
        sendJson(request, 404, doc);
        return;
    }

    beer->name = name;
    saveIndex();
    logEventNow(
        "beer named",
        String(id.c_str()) + (name.empty() ? String(", name removed") : String(" as ") + name.c_str())
    );

    doc["success"] = true;
    doc["id"] = id;
    if (name.empty())
    {
        doc["name"] = nullptr;
    }
    else
    {
        doc["name"] = name;
    }
    sendJson(request, 200, doc);
}

enum class Part : uint8_t
{
    None,
    Image,
    Thumbnail,
};

struct LibraryUpload
{
    // False for an upload turned away while another was in progress: it mustn't
    // touch the other one's files.
    bool owner = false;
    File file;
    Part part = Part::None;
    size_t partBytes = 0;
    size_t imageBytes = 0;
    size_t thumbnailBytes = 0;
    uint32_t crc = 0;
    int errorCode = 0;
    const char* error = nullptr;
};

static bool uploading = false;

static void failUpload(LibraryUpload* upload, int code, const char* message)
{
    if (!upload->error)
    {
        upload->errorCode = code;
        upload->error = message;
    }

    if (upload->file)
    {
        upload->file.close();
    }
}

// Removes the upload's working files, unless they became a beer, and lets the
// next upload start.
static void endUpload(LibraryUpload* upload)
{
    if (upload->file)
    {
        upload->file.close();
    }

    if (upload->owner)
    {
        removeDataFile(imageUploadPath);
        removeDataFile(thumbnailUploadPath);
        uploading = false;
    }

    delete upload;
}

static void handleUpload(
    AsyncWebServerRequest* request,
    const String& filename,
    size_t index,
    uint8_t* data,
    size_t len,
    bool final
)
{
    LibraryUpload* upload = static_cast<LibraryUpload*>(request->_tempObject);

    if (!upload)
    {
        upload = new (std::nothrow) LibraryUpload();
        if (!upload)
        {
            return;
        }

        request->_tempObject = upload;
        request->onDisconnect(
            [request]()
            {
                LibraryUpload* unfinished = static_cast<LibraryUpload*>(request->_tempObject);
                request->_tempObject = nullptr;
                if (unfinished)
                {
                    endUpload(unfinished);
                    logEvent("beer upload failed", "the connection closed before it finished");
                }
            }
        );

        if (uploading)
        {
            failUpload(upload, 503, "Another beer is being saved. Try again in a moment.");
            return;
        }

        upload->owner = true;
        uploading = true;

        size_t freeBytes = DataFS.totalBytes() - DataFS.usedBytes();
        if (request->contentLength() + spareBytes > freeBytes)
        {
            failUpload(upload, 507, "There isn't enough room on this tap to save the beer.");
            return;
        }
    }

    if (upload->error)
    {
        return;
    }

    if (index == 0)
    {
        upload->part =
            filename == "image.jpg" ? Part::Image :
            filename == "thumbnail.jpg" ? Part::Thumbnail :
            Part::None;

        bool repeated =
            (upload->part == Part::Image && upload->imageBytes > 0) ||
            (upload->part == Part::Thumbnail && upload->thumbnailBytes > 0);

        if (upload->part == Part::None || repeated)
        {
            failUpload(upload, 400, "Send one image.jpg and one thumbnail.jpg.");
            return;
        }

        if (!BeerLibrary::isJpegStart(data, len))
        {
            failUpload(upload, 400, "The beer's pictures must be JPEGs.");
            return;
        }

        const char* path = upload->part == Part::Image ? imageUploadPath : thumbnailUploadPath;
        removeDataFile(path);
        upload->file = DataFS.open(path, "w");
        upload->partBytes = 0;
        upload->crc = upload->part == Part::Image ? 0 : upload->crc;

        if (!upload->file)
        {
            failUpload(upload, 500, "Unable to save the beer.");
            return;
        }
    }

    bool image = upload->part == Part::Image;
    if (upload->partBytes + len > (image ? BeerLibrary::MaxImageBytes : BeerLibrary::MaxThumbnailBytes))
    {
        failUpload(
            upload,
            413,
            image ? "The picture must be at most 70 KB." : "The thumbnail must be at most 16 KB."
        );
        return;
    }

    if (upload->file.write(data, len) != len)
    {
        failUpload(upload, 500, "Unable to save the beer.");
        return;
    }

    if (image)
    {
        upload->crc = esp_crc32_le(upload->crc, data, len);
    }
    upload->partBytes += len;

    if (final)
    {
        upload->file.close();
        (image ? upload->imageBytes : upload->thumbnailBytes) = upload->partBytes;
    }
}

static const char* linesRules = "A beer's lines must be a JSON list of at most 4 KB, on one line.";

// Keeps a beer's lines ("[]" for none) in <id>.lines, written whole and then
// swapped in, so a power cut leaves the old ones. False if they couldn't be
// saved, when the beer keeps its old lines.
static bool saveLines(const std::string& id, const std::string& lines)
{
    if (lines == "[]")
    {
        return removeDataFile(linesPath(id));
    }

    File file = DataFS.open(linesUploadPath, "w");
    if (!file)
    {
        return false;
    }

    bool written = file.write(reinterpret_cast<const uint8_t*>(lines.data()), lines.size()) == lines.size();
    file.close();

    if (!written || !DataFS.rename(linesUploadPath, linesPath(id)))
    {
        removeDataFile(linesUploadPath);
        return false;
    }

    return true;
}

// Notes whether a beer now has lines, after markShown.
static void markLines(const std::string& id, bool hasLines)
{
    auto beer = findBeer(id);
    if (beer != beers.end())
    {
        beer->lines = hasLines;
    }
}

static void handleUploadFinished(AsyncWebServerRequest* request)
{
    LibraryUpload* upload = static_cast<LibraryUpload*>(request->_tempObject);
    request->_tempObject = nullptr;

    JsonDocument doc;
    doc["capacity"] = BeerLibrary::Capacity;

    if (upload && !upload->error && (upload->imageBytes == 0 || upload->thumbnailBytes == 0))
    {
        failUpload(upload, 400, "Send one image.jpg and one thumbnail.jpg.");
    }

    // The beer's name, an optional text part beside the pictures. Asked for as a
    // field, not a file: while the server reads each file part, it keeps that
    // part's own name as a file parameter called "name" too.
    const AsyncWebParameter* nameField = request->getParam("name", true, false);
    std::string name;
    if (upload && !upload->error && nameField && !BeerLibrary::tidyName(nameField->value().c_str(), name))
    {
        failUpload(upload, 400, nameRules);
    }

    // The beer's lines, an optional text part too: they replace this copy's,
    // "[]" taking them away. Left out, the copy keeps its own, so a page from
    // before lines can't wipe them.
    const AsyncWebParameter* linesField = request->getParam("lines", true, false);
    std::string lines = linesField ? linesField->value().c_str() : "";
    if (upload && !upload->error && linesField && !BeerLibrary::isLinesText(lines))
    {
        failUpload(upload, 400, linesRules);
    }
    bool hasLines = linesField && lines != "[]";

    if (!upload || upload->error)
    {
        doc["success"] = false;
        doc["message"] = upload ? upload->error : "Send one image.jpg and one thumbnail.jpg.";
        int code = upload ? upload->errorCode : 400;

        if (upload)
        {
            logEvent("beer upload failed", upload->error);
            endUpload(upload);
        }

        sendJson(request, code, doc);
        return;
    }

    std::string id = BeerLibrary::idFor(upload->crc);
    doc["id"] = id;

    // Already here: shown again, named if it had no name, and with the lines
    // sent, if they were.
    auto known = findBeer(id);
    if (known != beers.end())
    {
        endUpload(upload);

        if (linesField && !saveLines(id, lines))
        {
            logEvent("beer upload failed", "unable to save its lines");

            doc["success"] = false;
            doc["message"] = "Unable to save the beer's lines.";
            sendJson(request, 500, doc);
            return;
        }

        bool linesNow = linesField ? hasLines : known->lines;
        markShown(id, name);
        markLines(id, linesNow);
        logEvent("beer shown again", String(id.c_str()) + (linesNow ? ", with lines" : ""));

        doc["success"] = true;
        doc["saved"] = false;
        doc["count"] = beers.size();
        sendJson(request, 200, doc);
        return;
    }

    size_t count = beers.size();
    if (count >= BeerLibrary::Capacity)
    {
        endUpload(upload);
        logEvent("beer not saved", "the library is full");

        doc["success"] = false;
        doc["full"] = true;
        doc["count"] = count;
        doc["message"] = "This tap's library is full. Remove a beer first.";
        sendJson(request, 409, doc);
        return;
    }

    // The lines first, so a beer is never saved without the lines sent with it.
    bool saved =
        (!hasLines || saveLines(id, lines)) &&
        DataFS.rename(thumbnailUploadPath, thumbnailPath(id)) &&
        DataFS.rename(imageUploadPath, imagePath(id));
    size_t imageBytes = upload->imageBytes;
    endUpload(upload);

    if (!saved)
    {
        removeDataFile(linesPath(id));
        removeDataFile(thumbnailPath(id));
        logEvent("beer upload failed", "unable to save the files");

        doc["success"] = false;
        doc["message"] = "Unable to save the beer.";
        sendJson(request, 500, doc);
        return;
    }

    markShown(id, name);
    markLines(id, hasLines);
    logEventNow(
        "beer saved",
        String(id.c_str()) + ", " + String(imageBytes) + " bytes" + (hasLines ? ", with lines" : "")
    );

    doc["success"] = true;
    doc["saved"] = true;
    doc["count"] = count + 1;
    sendJson(request, 200, doc);
}

void startLibrary()
{
    if (!DataFS.exists(folder))
    {
        DataFS.mkdir(folder);
    }

    removeDataFile(imageUploadPath);
    removeDataFile(thumbnailUploadPath);
    removeDataFile(linesUploadPath);
    removeDataFile(newIndexPath);

    // The beers are the pictures in the folder; the index says when each was
    // last shown.
    std::string indexText;
    File index = DataFS.exists(indexPath) ? DataFS.open(indexPath, "r") : File();
    if (index)
    {
        indexText = index.readString().c_str();
        index.close();
    }
    std::vector<Shown> indexed = BeerLibrary::parseIndex(indexText);

    std::vector<std::string> names = fileNames();

    beers.clear();
    for (const std::string& name : names)
    {
        std::string id;
        FileKind kind = BeerLibrary::fileKind(name, id);

        if (kind == FileKind::Image)
        {
            auto known = std::find_if(
                indexed.begin(),
                indexed.end(),
                [&id](const Shown& beer) { return beer.id == id; }
            );
            beers.push_back({
                id,
                known != indexed.end() ? known->seconds : 0,
                known != indexed.end() ? known->name : std::string(),
            });
        }
    }
    BeerLibrary::sortByShown(beers);

    // Removes anything else, such as a thumbnail or lines whose picture was
    // removed when the power went, or files from an older version.
    for (const std::string& name : names)
    {
        std::string id;
        FileKind kind = BeerLibrary::fileKind(name, id);
        auto beer = kind == FileKind::None ? beers.end() : findBeer(id);
        bool keep =
            name == "index.txt" ||
            kind == FileKind::Image ||
            ((kind == FileKind::Thumbnail || kind == FileKind::Lines) && beer != beers.end());

        if (kind == FileKind::Lines && keep)
        {
            beer->lines = true;
        }

        if (!keep)
        {
            removeDataFile(pathFor(name));
        }
    }

    // Brings the index into line, as after a power cut part-way through a save.
    if (BeerLibrary::formatIndex(beers) != indexText)
    {
        saveIndex();
    }
}

void addLibraryRoutes(AsyncWebServer& server)
{
    server.on(AsyncURIMatcher::exact("/library"), HTTP_GET, handleList)
        .addMiddleware(allowTapPages);

    server.on(AsyncURIMatcher::exact("/library"), HTTP_POST, handleUploadFinished, handleUpload)
        .addMiddleware(allowTapPages);

    server.on(AsyncURIMatcher::exact("/library/remove"), HTTP_POST, handleRemove)
        .addMiddleware(allowTapPages);

    server.on(AsyncURIMatcher::exact("/library/name"), HTTP_POST, handleName)
        .addMiddleware(allowTapPages);

    server.on(AsyncURIMatcher::prefix("/library/"), HTTP_GET, handleFile)
        .addMiddleware(allowTapPages);
}

void addLibraryStatus(JsonObject library)
{
    library["count"] = beers.size();
    library["capacity"] = BeerLibrary::Capacity;
}

bool clearLibrary()
{
    bool cleared = true;
    for (const std::string& name : fileNames())
    {
        cleared = removeDataFile(pathFor(name)) && cleared;
    }

    beers.clear();

    return cleared;
}
