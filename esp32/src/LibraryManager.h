#pragma once

#include <ArduinoJson.h>
#include <ESPAsyncWebServer.h>

// The beer library: up to BeerLibrary::Capacity beers in the data partition, kept
// over uploads, updates and restarts. The web app does all the image work; this
// stores, lists and removes them (see lib/BeerLibrary for the rules).
//
//   GET  /library            {"capacity", "beers": [{"id", "name", "lines",
//                            "shownAt"}]}, last shown first. lines is whether
//                            it has some; shownAt is null if the clock wasn't
//                            set.
//   GET  /library/<id>.jpg   the picture, <id>.thumb.jpg its thumbnail, and
//                            <id>.lines its lines (JSON), if it has some
//   POST /library            multipart, with files named image.jpg and
//                            thumbnail.jpg, and optional text parts name and
//                            lines. Saves the beer, or marks it shown now if
//                            this tap has it. 409 with "full" when full.
//   POST /library/name       id and name: names a beer, or takes its name away
//   POST /library/remove     ids=<id>,<id>: removes those beers, at most 10
//
// Pages on the local network, such as another tap's, may use these routes.

// Makes the library's folder, removes any half-finished upload and reads which
// beers this tap has. Call after mountStorage() and before the web server
// starts.
void startLibrary();

void addLibraryRoutes(AsyncWebServer& server);

// Middleware that lets other taps' pages read a route's answer: at home, pages on
// the local network, such as another tap's or the web app's dev server; away from
// home, another tap's page through the home's proxy.
void allowTapPages(AsyncWebServerRequest* request, ArMiddlewareNext next);

// For /status: how many beers this tap has, of how many.
void addLibraryStatus(JsonObject library);

// Removes every beer, for a factory reset that asks for it.
bool clearLibrary();
