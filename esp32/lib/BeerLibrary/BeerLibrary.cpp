#include "BeerLibrary.h"

#include <algorithm>
#include <cctype>
#include <cstring>
#include <stdio.h>

namespace BeerLibrary
{
    static const size_t IdLength = 8;

    static bool isLowerHex(char character)
    {
        return (character >= '0' && character <= '9') || (character >= 'a' && character <= 'f');
    }

    std::string idFor(uint32_t crc)
    {
        char text[IdLength + 1];
        snprintf(text, sizeof(text), "%08lx", static_cast<unsigned long>(crc));

        return text;
    }

    bool isId(const std::string& text)
    {
        return text.size() == IdLength && std::all_of(text.begin(), text.end(), isLowerHex);
    }

    std::vector<std::string> parseIds(const std::string& list)
    {
        std::vector<std::string> ids;
        size_t start = 0;

        while (start <= list.size())
        {
            size_t end = list.find(',', start);
            if (end == std::string::npos)
            {
                end = list.size();
            }

            std::string id = list.substr(start, end - start);
            if (isId(id) && std::find(ids.begin(), ids.end(), id) == ids.end())
            {
                ids.push_back(id);
            }

            start = end + 1;
        }

        return ids;
    }

    static bool endsWith(const std::string& text, const std::string& ending)
    {
        return text.size() >= ending.size() &&
            text.compare(text.size() - ending.size(), ending.size(), ending) == 0;
    }

    FileKind fileKind(const std::string& name, std::string& id)
    {
        const std::string thumbnail = ".thumb.jpg";
        const std::string image = ".jpg";
        const std::string lines = ".lines";

        if (name.size() == IdLength + thumbnail.size() && endsWith(name, thumbnail))
        {
            id = name.substr(0, IdLength);
            return isId(id) ? FileKind::Thumbnail : FileKind::None;
        }

        if (name.size() == IdLength + image.size() && endsWith(name, image))
        {
            id = name.substr(0, IdLength);
            return isId(id) ? FileKind::Image : FileKind::None;
        }

        if (name.size() == IdLength + lines.size() && endsWith(name, lines))
        {
            id = name.substr(0, IdLength);
            return isId(id) ? FileKind::Lines : FileKind::None;
        }

        return FileKind::None;
    }

    bool isJpegStart(const uint8_t* data, size_t length)
    {
        return length >= 3 && data[0] == 0xFF && data[1] == 0xD8 && data[2] == 0xFF;
    }

    void sortByShown(std::vector<Shown>& beers)
    {
        std::sort(
            beers.begin(),
            beers.end(),
            [](const Shown& a, const Shown& b)
            {
                return a.seconds != b.seconds ? a.seconds > b.seconds : a.id < b.id;
            }
        );
    }

    // The code point of the character at index in UTF-8, moving index past it, or
    // -1 if the bytes there aren't UTF-8 (cut short, overlong, a surrogate, or
    // beyond U+10FFFF).
    static int32_t nextCodePoint(const std::string& text, size_t& index)
    {
        uint8_t first = static_cast<uint8_t>(text[index]);
        int32_t codePoint;
        size_t length;

        if (first < 0x80)
        {
            index++;
            return first;
        }
        else if (first >= 0xC2 && first <= 0xDF)
        {
            length = 2;
            codePoint = first & 0x1F;
        }
        else if (first >= 0xE0 && first <= 0xEF)
        {
            length = 3;
            codePoint = first & 0x0F;
        }
        else if (first >= 0xF0 && first <= 0xF4)
        {
            length = 4;
            codePoint = first & 0x07;
        }
        else
        {
            return -1;
        }

        if (index + length > text.size())
        {
            return -1;
        }

        for (size_t next = 1; next < length; next++)
        {
            uint8_t byte = static_cast<uint8_t>(text[index + next]);
            if ((byte & 0xC0) != 0x80)
            {
                return -1;
            }
            codePoint = (codePoint << 6) | (byte & 0x3F);
        }

        static const int32_t smallest[] = { 0, 0, 0x80, 0x800, 0x10000 };
        if (codePoint < smallest[length] ||
            (codePoint >= 0xD800 && codePoint <= 0xDFFF) ||
            codePoint > 0x10FFFF)
        {
            return -1;
        }

        index += length;
        return codePoint;
    }

    // C0 and C1 control characters, such as line breaks and tabs.
    static bool isControl(int32_t codePoint)
    {
        return codePoint < 0x20 || (codePoint >= 0x7F && codePoint < 0xA0);
    }

    bool tidyName(const std::string& text, std::string& name)
    {
        std::string tidied;
        size_t characters = 0;
        bool spaceBefore = false;

        for (size_t index = 0; index < text.size();)
        {
            size_t start = index;
            int32_t codePoint = nextCodePoint(text, index);

            if (codePoint < 0 || isControl(codePoint))
            {
                return false;
            }

            // A space is written only before the next character, so none are kept
            // at either end, and a run of them becomes one.
            if (codePoint == ' ')
            {
                spaceBefore = !tidied.empty();
                continue;
            }

            if (spaceBefore)
            {
                tidied += ' ';
                characters++;
                spaceBefore = false;
            }

            tidied.append(text, start, index - start);
            characters++;

            if (characters > MaxNameCharacters)
            {
                return false;
            }
        }

        name = tidied;
        return true;
    }

    // Arrays and objects inside each other: a beer's lines need 2, and a limit
    // keeps "[[[[..." from running the stack out.
    static const int MaxJsonDepth = 8;

    // A strict JSON reader that only says whether text is JSON, copying
    // nothing: each function reads one part at `at` and moves past it, or
    // returns false.
    class JsonChecker
    {
    public:
        explicit JsonChecker(const std::string& text) : text(text) {}

        // The whole text is one JSON array.
        bool isArray()
        {
            return !text.empty() && text[0] == '[' && value(0) && at == text.size();
        }

    private:
        const std::string& text;
        size_t at = 0;

        bool more() const { return at < text.size(); }
        bool next(char character) const { return more() && text[at] == character; }

        void skipSpaces()
        {
            while (more() && (text[at] == ' ' || text[at] == '\t' || text[at] == '\n' || text[at] == '\r'))
            {
                at++;
            }
        }

        bool word(const char* expected)
        {
            size_t length = strlen(expected);

            if (text.compare(at, length, expected) != 0)
            {
                return false;
            }

            at += length;
            return true;
        }

        bool digits()
        {
            size_t start = at;

            while (more() && text[at] >= '0' && text[at] <= '9')
            {
                at++;
            }

            return at > start;
        }

        // -12, 0, 5.2, 1e3: no leading zeros, a digit either side of a point.
        bool number()
        {
            if (next('-'))
            {
                at++;
            }

            if (next('0'))
            {
                at++;
            }
            else if (!digits())
            {
                return false;
            }

            if (next('.'))
            {
                at++;

                if (!digits())
                {
                    return false;
                }
            }

            if (next('e') || next('E'))
            {
                at++;

                if (next('+') || next('-'))
                {
                    at++;
                }

                if (!digits())
                {
                    return false;
                }
            }

            return true;
        }

        // In double quotes, with only JSON's escapes, and no control characters.
        bool string()
        {
            if (!next('"'))
            {
                return false;
            }

            at++;

            while (more())
            {
                unsigned char character = static_cast<unsigned char>(text[at++]);

                if (character == '"')
                {
                    return true;
                }

                if (character < 0x20)
                {
                    return false;
                }

                if (character != '\\')
                {
                    continue;
                }

                if (!more())
                {
                    return false;
                }

                char escaped = text[at++];

                if (escaped == 'u')
                {
                    for (int digit = 0; digit < 4; digit++)
                    {
                        if (!more() || !isxdigit(static_cast<unsigned char>(text[at])))
                        {
                            return false;
                        }

                        at++;
                    }
                }
                else if (escaped == '\0' || !strchr("\"\\/bfnrt", escaped))
                {
                    return false;
                }
            }

            return false;
        }

        // Values between open and close, split by commas; an object's each after
        // a string and a colon.
        bool items(char close, bool named, int depth)
        {
            if (depth > MaxJsonDepth)
            {
                return false;
            }

            at++;
            skipSpaces();

            if (next(close))
            {
                at++;
                return true;
            }

            while (true)
            {
                if (named)
                {
                    skipSpaces();

                    if (!string())
                    {
                        return false;
                    }

                    skipSpaces();

                    if (!next(':'))
                    {
                        return false;
                    }

                    at++;
                }

                if (!value(depth))
                {
                    return false;
                }

                skipSpaces();

                if (next(close))
                {
                    at++;
                    return true;
                }

                if (!next(','))
                {
                    return false;
                }

                at++;
            }
        }

        bool value(int depth)
        {
            skipSpaces();

            if (!more())
            {
                return false;
            }

            switch (text[at])
            {
            case '[':
                return items(']', false, depth + 1);
            case '{':
                return items('}', true, depth + 1);
            case '"':
                return string();
            case 't':
                return word("true");
            case 'f':
                return word("false");
            case 'n':
                return word("null");
            default:
                return number();
            }
        }
    };

    bool isLinesText(const std::string& text)
    {
        if (text.size() < 2 || text.size() > MaxLinesBytes || text.front() != '[' || text.back() != ']')
        {
            return false;
        }

        for (size_t index = 0; index < text.size();)
        {
            int32_t codePoint = nextCodePoint(text, index);

            if (codePoint < 0 || isControl(codePoint))
            {
                return false;
            }
        }

        // Real JSON, so a good copy is never replaced by one nothing can read.
        return JsonChecker(text).isArray();
    }

    std::string formatIndex(const std::vector<Shown>& beers)
    {
        std::string text;

        for (const Shown& beer : beers)
        {
            char line[32];
            snprintf(line, sizeof(line), "%s %lld", beer.id.c_str(), static_cast<long long>(beer.seconds));
            text += line;

            if (!beer.name.empty())
            {
                text += ' ';
                text += beer.name;
            }

            text += '\n';
        }

        return text;
    }

    std::vector<Shown> parseIndex(const std::string& text)
    {
        std::vector<Shown> beers;
        size_t start = 0;

        while (start < text.size())
        {
            size_t end = text.find('\n', start);
            if (end == std::string::npos)
            {
                end = text.size();
            }

            std::string line = text.substr(start, end - start);
            size_t space = line.find(' ');
            start = end + 1;

            if (space == std::string::npos)
            {
                continue;
            }

            // "<id> <seconds>", or "<id> <seconds> <name>": the name is the rest of
            // the line.
            std::string id = line.substr(0, space);
            size_t nameSpace = line.find(' ', space + 1);
            std::string seconds = line.substr(
                space + 1,
                nameSpace == std::string::npos ? std::string::npos : nameSpace - space - 1
            );
            // A name that breaks the rules is left out; the beer stays.
            std::string name;
            if (nameSpace != std::string::npos)
            {
                tidyName(line.substr(nameSpace + 1), name);
            }

            bool digits = !seconds.empty() && seconds.size() <= 18 &&
                std::all_of(seconds.begin(), seconds.end(), [](char c) { return c >= '0' && c <= '9'; });

            bool known = std::any_of(
                beers.begin(),
                beers.end(),
                [&id](const Shown& beer) { return beer.id == id; }
            );

            if (isId(id) && digits && !known)
            {
                beers.push_back({ id, std::stoll(seconds), name });
            }
        }

        return beers;
    }

    // "192.168.0.109" as its four numbers, each 0-255 written plainly.
    static bool parseIpv4(const std::string& host, int parts[4])
    {
        size_t start = 0;

        for (int part = 0; part < 4; part++)
        {
            size_t end = part < 3 ? host.find('.', start) : host.size();
            if (end == std::string::npos || end == start || end - start > 3)
            {
                return false;
            }

            int value = 0;
            for (size_t index = start; index < end; index++)
            {
                if (host[index] < '0' || host[index] > '9')
                {
                    return false;
                }
                value = value * 10 + (host[index] - '0');
            }

            if (value > 255)
            {
                return false;
            }

            parts[part] = value;
            start = end + 1;
        }

        return true;
    }

    // Letters, digits, hyphens and dots, as in "davbar-tap2.local".
    static bool isHostName(const std::string& host)
    {
        return !host.empty() && std::all_of(
            host.begin(),
            host.end(),
            [](char character)
            {
                return (character >= 'a' && character <= 'z') ||
                    (character >= '0' && character <= '9') ||
                    character == '-' ||
                    character == '.';
            }
        );
    }

    // Splits "davbar-tap2.local:80" into its host and port, or -1 for no port.
    // False for a port that isn't 1 to 5 digits.
    static bool splitHostAndPort(const std::string& authority, std::string& host, long& port)
    {
        size_t colon = authority.find(':');
        if (colon == std::string::npos)
        {
            host = authority;
            port = -1;
            return true;
        }

        std::string digits = authority.substr(colon + 1);
        if (digits.empty() || digits.size() > 5 ||
            !std::all_of(digits.begin(), digits.end(), [](char c) { return c >= '0' && c <= '9'; }))
        {
            return false;
        }

        host = authority.substr(0, colon);
        port = 0;
        for (char digit : digits)
        {
            port = port * 10 + (digit - '0');
        }
        return true;
    }

    bool isLocalOrigin(const std::string& origin)
    {
        const std::string scheme = "http://";
        if (origin.compare(0, scheme.size(), scheme) != 0)
        {
            return false;
        }

        // An origin is only a scheme, a host and maybe a port.
        std::string host;
        long port;
        if (!splitHostAndPort(origin.substr(scheme.size()), host, port))
        {
            return false;
        }

        if (host == "localhost")
        {
            return true;
        }

        int parts[4];
        if (parseIpv4(host, parts))
        {
            return parts[0] == 10 ||
                parts[0] == 127 ||
                (parts[0] == 172 && parts[1] >= 16 && parts[1] <= 31) ||
                (parts[0] == 192 && parts[1] == 168);
        }

        const std::string local = ".local";
        return isHostName(host) && host.size() > local.size() && endsWith(host, local) &&
            host[host.size() - local.size() - 1] != '.';
    }

    bool isRemoteTapOrigin(
        const std::string& origin,
        const std::string& requestHost,
        const std::vector<int>& tapPorts)
    {
        const std::string scheme = "https://";
        if (origin.compare(0, scheme.size(), scheme) != 0)
        {
            return false;
        }

        std::string host;
        long port;
        if (!splitHostAndPort(origin.substr(scheme.size()), host, port) || port <= 0 ||
            std::find(tapPorts.begin(), tapPorts.end(), port) == tapPorts.end())
        {
            return false;
        }

        std::string askedHost;
        long askedPort;
        return splitHostAndPort(requestHost, askedHost, askedPort) && isHostName(host) &&
            host == askedHost;
    }
}
