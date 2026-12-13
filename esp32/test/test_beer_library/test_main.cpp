// Runs on the laptop: pio test -d esp32 -e native
// The beer library's rules: IDs, file names, JPEGs, the index, beers' names and
// lines, and which pages may read and remove beers, at home and through the home's
// proxy.

#include <BeerLibrary.h>
#include <unity.h>

using BeerLibrary::FileKind;

void setUp() {}

void tearDown() {}

static void test_ids_are_the_crc_in_8_lowercase_hex_digits()
{
    TEST_ASSERT_EQUAL_STRING("1a2b3c4d", BeerLibrary::idFor(0x1A2B3C4D).c_str());
    TEST_ASSERT_EQUAL_STRING("0000002a", BeerLibrary::idFor(42).c_str());
    TEST_ASSERT_EQUAL_STRING("ffffffff", BeerLibrary::idFor(0xFFFFFFFF).c_str());

    TEST_ASSERT_TRUE(BeerLibrary::isId("1a2b3c4d"));
    TEST_ASSERT_FALSE(BeerLibrary::isId("1A2B3C4D"));
    TEST_ASSERT_FALSE(BeerLibrary::isId("1a2b3c4"));
    TEST_ASSERT_FALSE(BeerLibrary::isId("1a2b3c4d5"));
    TEST_ASSERT_FALSE(BeerLibrary::isId("../image"));
    TEST_ASSERT_FALSE(BeerLibrary::isId(""));
}

static void test_a_list_of_ids_keeps_each_valid_one_once_in_order()
{
    auto ids = BeerLibrary::parseIds("5e6f7a8b,1a2b3c4d,,nope,5e6f7a8b,../image.bin,0000002a,");

    TEST_ASSERT_EQUAL(3, ids.size());
    TEST_ASSERT_EQUAL_STRING("5e6f7a8b", ids[0].c_str());
    TEST_ASSERT_EQUAL_STRING("1a2b3c4d", ids[1].c_str());
    TEST_ASSERT_EQUAL_STRING("0000002a", ids[2].c_str());

    TEST_ASSERT_EQUAL(0, BeerLibrary::parseIds("").size());
}

static void test_only_a_beers_own_file_names_are_served()
{
    std::string id;

    TEST_ASSERT_TRUE(BeerLibrary::fileKind("1a2b3c4d.jpg", id) == FileKind::Image);
    TEST_ASSERT_EQUAL_STRING("1a2b3c4d", id.c_str());
    TEST_ASSERT_TRUE(BeerLibrary::fileKind("1a2b3c4d.thumb.jpg", id) == FileKind::Thumbnail);
    TEST_ASSERT_EQUAL_STRING("1a2b3c4d", id.c_str());

    TEST_ASSERT_TRUE(BeerLibrary::fileKind("1a2b3c4d.lines", id) == FileKind::Lines);
    TEST_ASSERT_EQUAL_STRING("1a2b3c4d", id.c_str());

    TEST_ASSERT_TRUE(BeerLibrary::fileKind("1a2b3c4d.shown", id) == FileKind::None);
    TEST_ASSERT_TRUE(BeerLibrary::fileKind("upload.lines", id) == FileKind::None);
    TEST_ASSERT_TRUE(BeerLibrary::fileKind("1a2b3c4d.lines.new", id) == FileKind::None);
    TEST_ASSERT_TRUE(BeerLibrary::fileKind("upload.jpg", id) == FileKind::None);
    TEST_ASSERT_TRUE(BeerLibrary::fileKind("upload.thumb.jpg", id) == FileKind::None);
    TEST_ASSERT_TRUE(BeerLibrary::fileKind("1A2B3C4D.jpg", id) == FileKind::None);
    TEST_ASSERT_TRUE(BeerLibrary::fileKind("../image.bin", id) == FileKind::None);
    TEST_ASSERT_TRUE(BeerLibrary::fileKind("", id) == FileKind::None);
}

static void test_jpegs_are_recognised_by_their_first_bytes()
{
    const uint8_t jpeg[] = {0xFF, 0xD8, 0xFF, 0xE0};
    const uint8_t png[] = {0x89, 'P', 'N', 'G'};

    TEST_ASSERT_TRUE(BeerLibrary::isJpegStart(jpeg, sizeof(jpeg)));
    TEST_ASSERT_FALSE(BeerLibrary::isJpegStart(png, sizeof(png)));
    TEST_ASSERT_FALSE(BeerLibrary::isJpegStart(jpeg, 2));
}

static void test_other_taps_and_local_pages_may_use_the_library()
{
    TEST_ASSERT_TRUE(BeerLibrary::isLocalOrigin("http://davbar-tap2.local"));
    TEST_ASSERT_TRUE(BeerLibrary::isLocalOrigin("http://davbar-tap2.local:80"));
    TEST_ASSERT_TRUE(BeerLibrary::isLocalOrigin("http://192.168.0.109"));
    TEST_ASSERT_TRUE(BeerLibrary::isLocalOrigin("http://10.183.167.251"));
    TEST_ASSERT_TRUE(BeerLibrary::isLocalOrigin("http://172.16.0.5"));
    TEST_ASSERT_TRUE(BeerLibrary::isLocalOrigin("http://172.31.255.1"));
    TEST_ASSERT_TRUE(BeerLibrary::isLocalOrigin("http://127.0.0.1:5199"));
    TEST_ASSERT_TRUE(BeerLibrary::isLocalOrigin("http://localhost:5199"));
}

static void test_websites_may_not_use_the_library()
{
    TEST_ASSERT_FALSE(BeerLibrary::isLocalOrigin("https://example.com"));
    TEST_ASSERT_FALSE(BeerLibrary::isLocalOrigin("http://example.com"));
    TEST_ASSERT_FALSE(BeerLibrary::isLocalOrigin("http://172.32.0.1"));
    TEST_ASSERT_FALSE(BeerLibrary::isLocalOrigin("http://8.8.8.8"));
    TEST_ASSERT_FALSE(BeerLibrary::isLocalOrigin("http://192.168.0.109.example.com"));
    TEST_ASSERT_FALSE(BeerLibrary::isLocalOrigin("http://davbar.local.example.com"));
    TEST_ASSERT_FALSE(BeerLibrary::isLocalOrigin("http://.local"));
    TEST_ASSERT_FALSE(BeerLibrary::isLocalOrigin("http://192.168.0.300"));
    TEST_ASSERT_FALSE(BeerLibrary::isLocalOrigin("http://192.168.0.109:"));
    TEST_ASSERT_FALSE(BeerLibrary::isLocalOrigin("http://192.168.0.109/path"));
    TEST_ASSERT_FALSE(BeerLibrary::isLocalOrigin("https://192.168.0.109"));
    TEST_ASSERT_FALSE(BeerLibrary::isLocalOrigin("null"));
    TEST_ASSERT_FALSE(BeerLibrary::isLocalOrigin(""));
}

static const std::vector<int> tapPorts = { 2724, 2725, 2726 };

static void test_other_taps_pages_through_the_proxy_may_use_the_library()
{
    TEST_ASSERT_TRUE(BeerLibrary::isRemoteTapOrigin(
        "https://home.example.org:2724", "home.example.org:2725", tapPorts));
    TEST_ASSERT_TRUE(BeerLibrary::isRemoteTapOrigin(
        "https://home.example.org:2726", "home.example.org:2725", tapPorts));
    // The tap's own page, and a proxy that leaves the port off
    TEST_ASSERT_TRUE(BeerLibrary::isRemoteTapOrigin(
        "https://home.example.org:2725", "home.example.org:2725", tapPorts));
    TEST_ASSERT_TRUE(BeerLibrary::isRemoteTapOrigin(
        "https://home.example.org:2724", "home.example.org", tapPorts));
}

static void test_other_pages_through_the_proxy_may_not_use_the_library()
{
    // Another website, or the same one at another name
    TEST_ASSERT_FALSE(BeerLibrary::isRemoteTapOrigin(
        "https://example.com:2724", "home.example.org:2725", tapPorts));
    TEST_ASSERT_FALSE(BeerLibrary::isRemoteTapOrigin(
        "https://evil.home.example.org:2724", "home.example.org:2725", tapPorts));
    TEST_ASSERT_FALSE(BeerLibrary::isRemoteTapOrigin(
        "https://home.example.org.evil.com:2724", "home.example.org:2725", tapPorts));
    // Something else behind the proxy, such as the media centre, or no port
    TEST_ASSERT_FALSE(BeerLibrary::isRemoteTapOrigin(
        "https://home.example.org:2650", "home.example.org:2725", tapPorts));
    TEST_ASSERT_FALSE(BeerLibrary::isRemoteTapOrigin(
        "https://home.example.org", "home.example.org:2725", tapPorts));
    TEST_ASSERT_FALSE(BeerLibrary::isRemoteTapOrigin(
        "https://home.example.org:0", "home.example.org:2725", { 0 }));
    // Not https, so not through the proxy and its login
    TEST_ASSERT_FALSE(BeerLibrary::isRemoteTapOrigin(
        "http://home.example.org:2724", "home.example.org:2725", tapPorts));
    // Bad origins and hosts
    TEST_ASSERT_FALSE(BeerLibrary::isRemoteTapOrigin(
        "https://home.example.org:2724/path", "home.example.org:2725", tapPorts));
    TEST_ASSERT_FALSE(BeerLibrary::isRemoteTapOrigin(
        "https://home.example.org:27245", "home.example.org:2725", tapPorts));
    TEST_ASSERT_FALSE(BeerLibrary::isRemoteTapOrigin(
        "https://home.example.org:", "home.example.org:2725", tapPorts));
    TEST_ASSERT_FALSE(BeerLibrary::isRemoteTapOrigin(
        "https://:2724", ":2725", tapPorts));
    TEST_ASSERT_FALSE(BeerLibrary::isRemoteTapOrigin(
        "https://home.example.org:2724", "", tapPorts));
    TEST_ASSERT_FALSE(BeerLibrary::isRemoteTapOrigin("null", "home.example.org:2725", tapPorts));
    TEST_ASSERT_FALSE(BeerLibrary::isRemoteTapOrigin("", "home.example.org:2725", tapPorts));
    // No remote ports in the profiles
    TEST_ASSERT_FALSE(BeerLibrary::isRemoteTapOrigin(
        "https://home.example.org:2724", "home.example.org:2725", {}));
}

static void test_the_index_lists_each_beer_and_when_it_was_shown()
{
    std::vector<BeerLibrary::Shown> beers = {
        { "1a2b3c4d", 1762768232 },
        { "0000002a", 0 },
    };

    TEST_ASSERT_EQUAL_STRING("1a2b3c4d 1762768232\n0000002a 0\n", BeerLibrary::formatIndex(beers).c_str());

    auto read = BeerLibrary::parseIndex(BeerLibrary::formatIndex(beers));
    TEST_ASSERT_EQUAL(2, read.size());
    TEST_ASSERT_EQUAL_STRING("1a2b3c4d", read[0].id.c_str());
    TEST_ASSERT_EQUAL_INT64(1762768232, read[0].seconds);
    TEST_ASSERT_EQUAL_STRING("0000002a", read[1].id.c_str());
    TEST_ASSERT_EQUAL_INT64(0, read[1].seconds);
}

static void test_a_damaged_index_keeps_the_lines_it_can_read()
{
    // Cut short by a power cut, a repeat and some junk
    auto read = BeerLibrary::parseIndex(
        "1a2b3c4d 1762768232\njunk\n5e6f7a8b x\n1a2b3c4d 5\nABCDEF12 7\n0000002a 17627"
    );

    TEST_ASSERT_EQUAL(2, read.size());
    TEST_ASSERT_EQUAL_STRING("1a2b3c4d", read[0].id.c_str());
    TEST_ASSERT_EQUAL_INT64(1762768232, read[0].seconds);
    TEST_ASSERT_EQUAL_STRING("0000002a", read[1].id.c_str());
    TEST_ASSERT_EQUAL_INT64(17627, read[1].seconds);

    TEST_ASSERT_EQUAL(0, BeerLibrary::parseIndex("").size());
}

static void test_the_index_keeps_each_beers_name()
{
    std::vector<BeerLibrary::Shown> beers = {
        { "1a2b3c4d", 1762768232, "Berlin Lager" },
        { "0000002a", 0, "" },
        { "5e6f7a8b", 7, "Märzen - 5.8%" },
    };

    TEST_ASSERT_EQUAL_STRING(
        "1a2b3c4d 1762768232 Berlin Lager\n0000002a 0\n5e6f7a8b 7 Märzen - 5.8%\n",
        BeerLibrary::formatIndex(beers).c_str()
    );

    auto read = BeerLibrary::parseIndex(BeerLibrary::formatIndex(beers));
    TEST_ASSERT_EQUAL(3, read.size());
    TEST_ASSERT_EQUAL_STRING("Berlin Lager", read[0].name.c_str());
    TEST_ASSERT_EQUAL_INT64(1762768232, read[0].seconds);
    TEST_ASSERT_EQUAL_STRING("", read[1].name.c_str());
    TEST_ASSERT_EQUAL_STRING("Märzen - 5.8%", read[2].name.c_str());
}

static void test_an_index_from_before_names_keeps_its_beers_and_times()
{
    auto read = BeerLibrary::parseIndex("1a2b3c4d 1762768232\n0000002a 0\n");

    TEST_ASSERT_EQUAL(2, read.size());
    TEST_ASSERT_EQUAL_INT64(1762768232, read[0].seconds);
    TEST_ASSERT_EQUAL_STRING("", read[0].name.c_str());
    TEST_ASSERT_EQUAL_STRING("", read[1].name.c_str());
}

static void test_a_name_that_breaks_the_rules_is_left_out_of_the_index_but_its_beer_stays()
{
    std::string tooLong(41, 'x');
    auto read = BeerLibrary::parseIndex(
        "1a2b3c4d 5 " + tooLong + "\n0000002a 6 Bad\xff name\n5e6f7a8b x Berlin Lager\n"
    );

    TEST_ASSERT_EQUAL(2, read.size());
    TEST_ASSERT_EQUAL_STRING("1a2b3c4d", read[0].id.c_str());
    TEST_ASSERT_EQUAL_STRING("", read[0].name.c_str());
    TEST_ASSERT_EQUAL_STRING("0000002a", read[1].id.c_str());
    TEST_ASSERT_EQUAL_STRING("", read[1].name.c_str());
}

// tidyName's result, or "(refused)"
static std::string tidied(const std::string& text)
{
    std::string name = "(refused)";
    return BeerLibrary::tidyName(text, name) ? name : "(refused)";
}

static void test_names_are_trimmed_with_one_space_between_words()
{
    TEST_ASSERT_EQUAL_STRING("Berlin Lager", tidied("Berlin Lager").c_str());
    TEST_ASSERT_EQUAL_STRING("Berlin Lager", tidied("  Berlin    Lager  ").c_str());
    TEST_ASSERT_EQUAL_STRING("", tidied("").c_str());
    TEST_ASSERT_EQUAL_STRING("", tidied("    ").c_str());
}

static void test_names_may_have_any_letters_and_punctuation()
{
    TEST_ASSERT_EQUAL_STRING("Scotty's Oatmeal Stout", tidied("Scotty's Oatmeal Stout").c_str());
    TEST_ASSERT_EQUAL_STRING("Märzen (5.8%) & Co.", tidied("Märzen (5.8%) & Co.").c_str());
    TEST_ASSERT_EQUAL_STRING("ビール 🍺", tidied("ビール 🍺").c_str());
}

static void test_names_are_at_most_40_characters_not_bytes()
{
    std::string forty(40, 'x');
    TEST_ASSERT_EQUAL_STRING(forty.c_str(), tidied(forty).c_str());
    TEST_ASSERT_EQUAL_STRING("(refused)", tidied(forty + "x").c_str());

    // 40 characters of 2 bytes each
    std::string umlauts;
    for (int count = 0; count < 40; count++)
    {
        umlauts += "ä";
    }
    TEST_ASSERT_EQUAL_STRING(umlauts.c_str(), tidied(umlauts).c_str());
    TEST_ASSERT_EQUAL_STRING("(refused)", tidied(umlauts + "ä").c_str());

    // Spaces trimmed off don't count
    TEST_ASSERT_EQUAL_STRING(forty.c_str(), tidied("   " + forty + "   ").c_str());
}

static void test_names_with_control_characters_or_broken_utf8_are_refused()
{
    TEST_ASSERT_EQUAL_STRING("(refused)", tidied("Berlin\nLager").c_str());
    TEST_ASSERT_EQUAL_STRING("(refused)", tidied("Berlin\rLager").c_str());
    TEST_ASSERT_EQUAL_STRING("(refused)", tidied("Berlin\tLager").c_str());
    TEST_ASSERT_EQUAL_STRING("(refused)", tidied(std::string("Berlin\0Lager", 12)).c_str());
    TEST_ASSERT_EQUAL_STRING("(refused)", tidied("Berlin\x7f").c_str());
    // U+0085, a C1 control character that some programs take as a line break
    TEST_ASSERT_EQUAL_STRING("(refused)", tidied("Berlin\xc2\x85Lager").c_str());
    // Not UTF-8: a lone continuation byte, a sequence cut short, an overlong "/",
    // a surrogate, and a Latin-1 "ä"
    TEST_ASSERT_EQUAL_STRING("(refused)", tidied("Berlin\x80").c_str());
    TEST_ASSERT_EQUAL_STRING("(refused)", tidied("Berlin\xc3").c_str());
    TEST_ASSERT_EQUAL_STRING("(refused)", tidied("Berlin\xc0\xaf").c_str());
    TEST_ASSERT_EQUAL_STRING("(refused)", tidied("Berlin\xed\xa0\x80").c_str());
    TEST_ASSERT_EQUAL_STRING("(refused)", tidied("M\xe4rzen").c_str());
}

static void test_a_beers_lines_are_a_json_array_on_one_line()
{
    TEST_ASSERT_TRUE(BeerLibrary::isLinesText("[]"));
    TEST_ASSERT_TRUE(BeerLibrary::isLinesText(
        "[{\"text\":\"5.2% ABV\",\"align\":\"centre\",\"y\":1,\"size\":36}]"));
    // Any letters, and JSON's escaped line breaks, which aren't line breaks
    TEST_ASSERT_TRUE(BeerLibrary::isLinesText("[{\"text\":\"M\xc3\xa4rzen \\n\"}]"));

    TEST_ASSERT_FALSE(BeerLibrary::isLinesText(""));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("["));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("{\"text\":\"Lager\"}"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[] "));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[{\"text\":\"Berlin\nLager\"}]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[{\"text\":\"Tab\there\"}]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[{\"text\":\"M\xe4rzen\"}]"));
}

static void test_a_beers_lines_are_strictly_json()
{
    // As the web app and the voice service write them, and all of JSON
    TEST_ASSERT_TRUE(BeerLibrary::isLinesText(
        "[{\"text\":\"Berlin\",\"align\":\"centre\",\"y\":0.123,\"size\":48,\"font\":\"Roboto\","
        "\"bold\":true,\"colour\":\"auto\",\"outline\":null,\"thickness\":\"normal\"}]"));
    TEST_ASSERT_TRUE(BeerLibrary::isLinesText(
        "[ -1, 0, 5.2, 1e3, 2.5E-2, false, \"\\\" \\\\ \\/ \\b \\f \\n \\r \\t \\u00e4\", {}, [] ]"));
    TEST_ASSERT_TRUE(BeerLibrary::isLinesText("[[[[[[[[]]]]]]]]"));

    // Brackets round something that isn't JSON
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[not JSON]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[1,]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[,1]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[1] [2]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[{\"text\" \"Lager\"}]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[{\"text\":\"Lager\",}]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[{text:\"Lager\"}]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("['Lager']"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[\"Lager]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[\"\\x\"]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[\"\\u12\"]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[01]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[1.]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[.5]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[1e]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[tru]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[True]"));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[{]"));
    // Too deep: 9 inside each other
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[[[[[[[[[]]]]]]]]]"));
}

static void test_a_beers_lines_are_at_most_4_kb()
{
    std::string most = "[\"" + std::string(BeerLibrary::MaxLinesBytes - 4, 'a') + "\"]";

    TEST_ASSERT_EQUAL(4096, most.size());
    TEST_ASSERT_TRUE(BeerLibrary::isLinesText(most));
    TEST_ASSERT_FALSE(BeerLibrary::isLinesText("[\"a" + most.substr(2)));
}

static void test_beers_are_listed_last_shown_first()
{
    std::vector<BeerLibrary::Shown> beers = {
        { "bbbbbbbb", 0 },
        { "11111111", 100 },
        { "aaaaaaaa", 0 },
        { "22222222", 300 },
    };

    BeerLibrary::sortByShown(beers);

    TEST_ASSERT_EQUAL_STRING("22222222", beers[0].id.c_str());
    TEST_ASSERT_EQUAL_STRING("11111111", beers[1].id.c_str());
    TEST_ASSERT_EQUAL_STRING("aaaaaaaa", beers[2].id.c_str());
    TEST_ASSERT_EQUAL_STRING("bbbbbbbb", beers[3].id.c_str());
}

int main()
{
    UNITY_BEGIN();
    RUN_TEST(test_ids_are_the_crc_in_8_lowercase_hex_digits);
    RUN_TEST(test_a_list_of_ids_keeps_each_valid_one_once_in_order);
    RUN_TEST(test_only_a_beers_own_file_names_are_served);
    RUN_TEST(test_jpegs_are_recognised_by_their_first_bytes);
    RUN_TEST(test_other_taps_and_local_pages_may_use_the_library);
    RUN_TEST(test_websites_may_not_use_the_library);
    RUN_TEST(test_other_taps_pages_through_the_proxy_may_use_the_library);
    RUN_TEST(test_other_pages_through_the_proxy_may_not_use_the_library);
    RUN_TEST(test_the_index_lists_each_beer_and_when_it_was_shown);
    RUN_TEST(test_a_damaged_index_keeps_the_lines_it_can_read);
    RUN_TEST(test_the_index_keeps_each_beers_name);
    RUN_TEST(test_an_index_from_before_names_keeps_its_beers_and_times);
    RUN_TEST(test_a_name_that_breaks_the_rules_is_left_out_of_the_index_but_its_beer_stays);
    RUN_TEST(test_names_are_trimmed_with_one_space_between_words);
    RUN_TEST(test_names_may_have_any_letters_and_punctuation);
    RUN_TEST(test_names_are_at_most_40_characters_not_bytes);
    RUN_TEST(test_names_with_control_characters_or_broken_utf8_are_refused);
    RUN_TEST(test_a_beers_lines_are_a_json_array_on_one_line);
    RUN_TEST(test_a_beers_lines_are_strictly_json);
    RUN_TEST(test_a_beers_lines_are_at_most_4_kb);
    RUN_TEST(test_beers_are_listed_last_shown_first);
    return UNITY_END();
}
