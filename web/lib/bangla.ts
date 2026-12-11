/**
 * Bijoy (SutonnyMJ / ANSI) → Unicode Bangla conversion.
 *
 * The glyph table follows the publicly documented Bijoy Classic layout.
 * `toBanglaUnicode` is safe to call on values that are already Unicode:
 * those are returned unchanged.
 */

const BENGALI_CHAR = /[\u0980-\u09ff]/

// Characters that only appear in legacy ANSI-encoded Bangla, plus the
// accent range used by SutonnyMJ glyphs.
const LEGACY_MARKER =
    /[\u00a0-\u00ff\u0152\u0153\u0160\u0161\u0178\u0192\u2018-\u201d\u2020\u2021\u2022\u2026\u2030\u2039\u203a\u02c6\u02dc\u00a4\u00ae\u00af\u2122]/

const B2U_SEQ: Record<string, string> = {
    "m&Z¡": "স্ত্ব",
    "”Q&e": "চ্ছ্ব",
    "Mªy": "গ্রু",
    "O&¶": "ঙ্ক্ষ",
    "`ª“": "দ্রু",
    "b&Ø": "ন্দ্ব",
    "g&å": "ম্ভ্র",
    "i‍¨": "র‍্য",
    "l&µ": "ষ্ক্র",
    "¯—y": "স্তু",
    "³&e": "ক্ত্ব",
    "¶&g": "ক্ষ্ম",
    "Ë&e": "ত্ত্ব",
    "š—¡": "ন্ত্ব",
    "K¡": "ক্ব",
    "K¨": "ক্য",
    "K©": "র্ক",
    "K¬": "ক্ল",
    "L¨": "খ্য",
    "L©": "র্খ",
    "L«": "খ্র",
    "M¥": "গ্ম",
    "M¨": "গ্য",
    "M©": "র্গ",
    "M«": "গ্র",
    "M­": "গ্ল",
    "Mœ": "গ্ন",
    "N¨": "ঘ্য",
    "N©": "র্ঘ",
    "N«": "ঘ্র",
    "O¨": "ঙ্য",
    "O©": "র্ঙ",
    "O«": "ঙ্র",
    "P¨": "চ্য",
    "P©": "র্চ",
    "P«": "চ্র",
    "Q¨": "ছ্য",
    "Q©": "র্ছ",
    "Q«": "ছ্র",
    "R¡": "জ্ব",
    "R¨": "জ্য",
    "R©": "র্জ",
    "R«": "জ্র",
    "S¨": "ঝ্য",
    "S©": "র্ঝ",
    "S«": "ঝ্র",
    "T¨": "ঞ্য",
    "T©": "র্ঞ",
    "T«": "ঞ্র",
    "U¡": "ট্ব",
    "U¥": "ট্ম",
    "U¨": "ট্য",
    "U©": "র্ট",
    "U«": "ট্র",
    "V¨": "ঠ্য",
    "V©": "র্ঠ",
    "V«": "ঠ্র",
    "W¨": "ড্য",
    "W©": "র্ড",
    "W«": "ড্র",
    "W়": "ড়",
    "X¨": "ঢ্য",
    "X©": "র্ঢ",
    "X«": "ঢ্র",
    "X়": "ঢ়",
    "Y^": "ণ্ব",
    "Y¨": "ণ্য",
    "Y©": "র্ণ",
    "Y«": "ণ্র",
    "Z¡": "ত্ব",
    "Z¥": "ত্ম",
    "Z¨": "ত্য",
    "Z©": "র্ত",
    "_¡": "থ্ব",
    "_¨": "থ্য",
    "_©": "র্থ",
    "_«": "থ্র",
    "`¨": "দ্য",
    "`©": "র্দ",
    "`«": "দ্র",
    "a¥": "ধ্ম",
    "a¨": "ধ্য",
    "a©": "র্ধ",
    "a«": "ধ্র",
    "aŸ": "ধ্ব",
    "b¥": "ন্ম",
    "b¨": "ন্য",
    "b©": "র্ন",
    "b«": "ন্র",
    "bœ": "ন্ন",
    "c¨": "প্য",
    "c©": "র্প",
    "c«": "প্র",
    "c­": "প্ল",
    "cœ": "প্ন",
    "d¨": "ফ্য",
    "d©": "র্ফ",
    "d«": "ফ্র",
    "d¬": "ফ্ল",
    "e¨": "ব্য",
    "e©": "র্ব",
    "e«": "ব্র",
    "e­": "ব্ল",
    "eŸ": "ব্ব",
    "f¨": "ভ্য",
    "f©": "র্ভ",
    "g¨": "ম্য",
    "g©": "র্ম",
    "g«": "ম্র",
    "gœ": "ম্ন",
    "h¨": "য্য",
    "h©": "র্য",
    "h«": "য্র",
    "h়": "য়",
    "i©": "র্র",
    "iƒ": "রূ",
    "i“": "রু",
    "j¥": "ল্ম",
    "j¦": "ল্ব",
    "j¨": "ল্য",
    "j©": "র্ল",
    "j«": "ল্র",
    "jø": "ল্ল",
    "k¥": "শ্ম",
    "k¦": "শ্ব",
    "k¨": "শ্য",
    "k©": "র্শ",
    "k«": "শ্র",
    "kø": "শ্ল",
    "kœ": "শ্ন",
    "l¨": "ষ্য",
    "l©": "র্ষ",
    "l«": "ষ্র",
    "m¨": "স্য",
    "m©": "র্স",
    "m«": "স্র",
    "mœ": "স্ন",
    "n¨": "হ্য",
    "n©": "র্হ",
    "n«": "হ্র",
    "n¬": "হ্ল",
    "nè": "হ্ণ",
    "¤^": "ম্ব",
    "¤¢": "ম্ভ",
    "¤§": "ম্ম",
    "¤­": "ম্ল",
    "¤ú": "ম্প",
    "®§": "ষ্ম",
    "®ú": "ষ্প",
    "®‹": "ষ্ক",
    "¯^": "স্ব",
    "¯§": "স্ম",
    "¯­": "স্ল",
    "¯¿": "স্ত্র",
    "¯ú": "স্প",
    "¯Œ": "স্ক্র",
    "¯—": "স্ত",
    "¯’": "স্থ",
    "¯‹": "স্ক",
    "¾¡": "জ্জ্ব",
    "ó«": "ষ্ট্র",
    "š^": "ন্ব",
    "š¿": "ন্ত্র",
    "š—": "ন্ত",
    "š‘": "ন্তু",
    "š’": "ন্থ",
    "˜M": "দ্গ",
    "˜N": "দ্ঘ",
    "”P": "চ্চ",
    "”Q": "চ্ছ",
    "”T": "চ্ঞ",
    "•L": "ঙ্খ",
    "•N": "ঙ্ঘ",
    "›U": "ন্ট",
    "›`": "ন্দ",
    "™¢": "দ্ভ",
    "°": "ক্ক",
    "±": "ক্ট",
    "³": "ক্ত",
    "µ": "ক্র",
    "¶": "ক্ষ",
    "·": "ক্স",
    "»": "গ্ধ",
    "¼": "ঙ্ক",
    "½": "ঙ্গ",
    "¾": "জ্জ",
    "À": "জ্ঝ",
    "Á": "জ্ঞ",
    "Â": "ঞ্চ",
    "Ã": "ঞ্ছ",
    "Ä": "ঞ্জ",
    "Å": "ঞ্ঝ",
    "Æ": "ট্ট",
    "Ç": "ড্ড",
    "È": "ণ্ট",
    "É": "ণ্ঠ",
    "Ê": "ণ্ড",
    "Ë": "ত্ত",
    "Ì": "ত্থ",
    "Î": "ত্র",
    "Ï": "দ্দ",
    "×": "দ্ধ",
    "Ø": "দ্ব",
    "Ù": "দ্ম",
    "Ú": "ন্ঠ",
    "Û": "ন্ড",
    "Ü": "ন্ধ",
    "Ý": "ন্স",
    "Þ": "প্ট",
    "ß": "প্ত",
    "à": "প্প",
    "á": "প্স",
    "â": "ব্জ",
    "ã": "ব্দ",
    "ä": "ব্ধ",
    "å": "ভ্র",
    "ç": "ম্ফ",
    "é": "ল্ক",
    "ê": "ল্গ",
    "ë": "ল্ট",
    "ì": "ল্ড",
    "í": "ল্প",
    "î": "ল্ফ",
    "ï": "শু",
    "ð": "শ্চ",
    "ò": "ষ্ণ",
    "ó": "ষ্ট",
    "ô": "ষ্ঠ",
    "õ": "ষ্ফ",
    "ö": "স্খ",
    "÷": "স্ট",
    "ù": "স্ফ",
    "û": "হু",
    "ü": "হৃ",
    "ý": "হ্ন",
    "þ": "হ্ম",
    "Av": "আ"
}

const B2U_SINGLE: Record<string, string> = {
    "0": "০",
    "1": "১",
    "2": "২",
    "3": "৩",
    "4": "৪",
    "5": "৫",
    "6": "৬",
    "7": "৭",
    "8": "৮",
    "9": "৯",
    "&": "্",
    "A": "অ",
    "B": "ই",
    "C": "ঈ",
    "D": "উ",
    "E": "ঊ",
    "F": "ঋ",
    "G": "এ",
    "H": "ঐ",
    "I": "ও",
    "J": "ঔ",
    "K": "ক",
    "L": "খ",
    "M": "গ",
    "N": "ঘ",
    "O": "ঙ",
    "P": "চ",
    "Q": "ছ",
    "R": "জ",
    "S": "ঝ",
    "T": "ঞ",
    "U": "ট",
    "V": "ঠ",
    "W": "ড",
    "X": "ঢ",
    "Y": "ণ",
    "Z": "ত",
    "_": "থ",
    "`": "দ",
    "a": "ধ",
    "b": "ন",
    "c": "প",
    "d": "ফ",
    "e": "ব",
    "f": "ভ",
    "g": "ম",
    "h": "য",
    "i": "র",
    "j": "ল",
    "k": "শ",
    "l": "ষ",
    "m": "স",
    "n": "হ",
    "o": "ড়",
    "p": "ঢ়",
    "q": "য়",
    "r": "ৎ",
    "s": "ং",
    "t": "ঃ",
    "u": "ঁ",
    "v": "া",
    "w": "ি",
    "x": "ী",
    "y": "ু",
    "z": "ু",
    "~": "ূ",
    "¨": "্য",
    "©": "র্",
    "ª": "্র",
    "«": "্র",
    "°": "ক্ক",
    "±": "ক্ট",
    "³": "ক্ত",
    "µ": "ক্র",
    "¶": "ক্ষ",
    "·": "ক্স",
    "¸": "গু",
    "»": "গ্ধ",
    "¼": "ঙ্ক",
    "½": "ঙ্গ",
    "¾": "জ্জ",
    "À": "জ্ঝ",
    "Á": "জ্ঞ",
    "Â": "ঞ্চ",
    "Ã": "ঞ্ছ",
    "Ä": "ঞ্জ",
    "Å": "ঞ্ঝ",
    "Æ": "ট্ট",
    "Ç": "ড্ড",
    "È": "ণ্ট",
    "É": "ণ্ঠ",
    "Ê": "ণ্ড",
    "Ë": "ত্ত",
    "Ì": "ত্থ",
    "Î": "ত্র",
    "Ï": "দ্দ",
    "Ö": "্র",
    "×": "দ্ধ",
    "Ø": "দ্ব",
    "Ù": "দ্ম",
    "Ú": "ন্ঠ",
    "Û": "ন্ড",
    "Ü": "ন্ধ",
    "Ý": "ন্স",
    "Þ": "প্ট",
    "ß": "প্ত",
    "à": "প্প",
    "á": "প্স",
    "â": "ব্জ",
    "ã": "ব্দ",
    "ä": "ব্ধ",
    "å": "ভ্র",
    "ç": "ম্ফ",
    "é": "ল্ক",
    "ê": "ল্গ",
    "ë": "ল্ট",
    "ì": "ল্ড",
    "í": "ল্প",
    "î": "ল্ফ",
    "ï": "শু",
    "ð": "শ্চ",
    "ò": "ষ্ণ",
    "ó": "ষ্ট",
    "ô": "ষ্ঠ",
    "õ": "ষ্ফ",
    "ö": "স্খ",
    "÷": "স্ট",
    "ù": "স্ফ",
    "û": "হু",
    "ü": "হৃ",
    "ý": "হ্ন",
    "þ": "হ্ম",
    "ÿ": "ক্ষ",
    "Š": "ৗ",
    "ˆ": "ৈ",
    "„": "ৃ",
    "†": "ে",
    "‡": "ে",
    "•": "ক্স",
    "…": "ৃ",
    "‰": "ৈ",
    "|": "।",
    "Ò": "“",
    "Ó": "”",
    "Ô": "‘",
    "Õ": "’"
}

const U2B_SEQ: Record<string, string> = {
    "ড়": "W়",
    "ঢ়": "X়",
    "য়": "h়",
    "আ": "Av",
    "ক্ত্ব": "³&e",
    "ক্ষ্ম": "¶&g",
    "ঙ্ক্ষ": "O&¶",
    "চ্ছ্ব": "”Q&e",
    "জ্জ্ব": "¾¡",
    "ত্ত্ব": "Ë&e",
    "ন্ত্ব": "š—¡",
    "ন্ত্র": "š¿",
    "ন্দ্ব": "b&Ø",
    "ম্ভ্র": "g&å",
    "ষ্ক্র": "l&µ",
    "ষ্ট্র": "ó«",
    "স্ক্র": "¯Œ",
    "স্ত্ব": "m&Z¡",
    "স্ত্র": "¯¿",
    "গ্রু": "Mªy",
    "দ্রু": "`ª“",
    "ন্তু": "š‘",
    "র‍্য": "i‍¨",
    "স্তু": "¯—y",
    "ক্ক": "°",
    "ক্ট": "±",
    "ক্ত": "³",
    "ক্ব": "K¡",
    "ক্য": "K¨",
    "ক্র": "µ",
    "ক্ল": "K¬",
    "ক্ষ": "¶",
    "ক্স": "·",
    "খ্য": "L¨",
    "খ্র": "L«",
    "গ্ধ": "»",
    "গ্ন": "Mœ",
    "গ্ম": "M¥",
    "গ্য": "M¨",
    "গ্র": "M«",
    "গ্ল": "M­",
    "ঘ্য": "N¨",
    "ঘ্র": "N«",
    "ঙ্ক": "¼",
    "ঙ্খ": "•L",
    "ঙ্গ": "½",
    "ঙ্ঘ": "•N",
    "ঙ্য": "O¨",
    "ঙ্র": "O«",
    "চ্চ": "”P",
    "চ্ছ": "”Q",
    "চ্ঞ": "”T",
    "চ্য": "P¨",
    "চ্র": "P«",
    "ছ্য": "Q¨",
    "ছ্র": "Q«",
    "জ্জ": "¾",
    "জ্ঝ": "À",
    "জ্ঞ": "Á",
    "জ্ব": "R¡",
    "জ্য": "R¨",
    "জ্র": "R«",
    "ঝ্য": "S¨",
    "ঝ্র": "S«",
    "ঞ্চ": "Â",
    "ঞ্ছ": "Ã",
    "ঞ্জ": "Ä",
    "ঞ্ঝ": "Å",
    "ঞ্য": "T¨",
    "ঞ্র": "T«",
    "ট্ট": "Æ",
    "ট্ব": "U¡",
    "ট্ম": "U¥",
    "ট্য": "U¨",
    "ট্র": "U«",
    "ঠ্য": "V¨",
    "ঠ্র": "V«",
    "ড্ড": "Ç",
    "ড্য": "W¨",
    "ড্র": "W«",
    "ঢ্য": "X¨",
    "ঢ্র": "X«",
    "ণ্ট": "È",
    "ণ্ঠ": "É",
    "ণ্ড": "Ê",
    "ণ্ব": "Y^",
    "ণ্য": "Y¨",
    "ণ্র": "Y«",
    "ত্ত": "Ë",
    "ত্থ": "Ì",
    "ত্ব": "Z¡",
    "ত্ম": "Z¥",
    "ত্য": "Z¨",
    "ত্র": "Î",
    "থ্ব": "_¡",
    "থ্য": "_¨",
    "থ্র": "_«",
    "দ্গ": "˜M",
    "দ্ঘ": "˜N",
    "দ্দ": "Ï",
    "দ্ধ": "×",
    "দ্ব": "Ø",
    "দ্ভ": "™¢",
    "দ্ম": "Ù",
    "দ্য": "`¨",
    "দ্র": "`«",
    "ধ্ব": "aŸ",
    "ধ্ম": "a¥",
    "ধ্য": "a¨",
    "ধ্র": "a«",
    "ন্ট": "›U",
    "ন্ঠ": "Ú",
    "ন্ড": "Û",
    "ন্ত": "š—",
    "ন্থ": "š’",
    "ন্দ": "›`",
    "ন্ধ": "Ü",
    "ন্ন": "bœ",
    "ন্ব": "š^",
    "ন্ম": "b¥",
    "ন্য": "b¨",
    "ন্র": "b«",
    "ন্স": "Ý",
    "প্ট": "Þ",
    "প্ত": "ß",
    "প্ন": "cœ",
    "প্প": "à",
    "প্য": "c¨",
    "প্র": "c«",
    "প্ল": "c­",
    "প্স": "á",
    "ফ্য": "d¨",
    "ফ্র": "d«",
    "ফ্ল": "d¬",
    "ব্জ": "â",
    "ব্দ": "ã",
    "ব্ধ": "ä",
    "ব্ব": "eŸ",
    "ব্য": "e¨",
    "ব্র": "e«",
    "ব্ল": "e­",
    "ভ্য": "f¨",
    "ভ্র": "å",
    "ম্ন": "gœ",
    "ম্প": "¤ú",
    "ম্ফ": "ç",
    "ম্ব": "¤^",
    "ম্ভ": "¤¢",
    "ম্ম": "¤§",
    "ম্য": "g¨",
    "ম্র": "g«",
    "ম্ল": "¤­",
    "য্য": "h¨",
    "য্র": "h«",
    "র্ক": "K©",
    "র্খ": "L©",
    "র্গ": "M©",
    "র্ঘ": "N©",
    "র্ঙ": "O©",
    "র্চ": "P©",
    "র্ছ": "Q©",
    "র্জ": "R©",
    "র্ঝ": "S©",
    "র্ঞ": "T©",
    "র্ট": "U©",
    "র্ঠ": "V©",
    "র্ড": "W©",
    "র্ঢ": "X©",
    "র্ণ": "Y©",
    "র্ত": "Z©",
    "র্থ": "_©",
    "র্দ": "`©",
    "র্ধ": "a©",
    "র্ন": "b©",
    "র্প": "c©",
    "র্ফ": "d©",
    "র্ব": "e©",
    "র্ভ": "f©",
    "র্ম": "g©",
    "র্য": "h©",
    "র্র": "i©",
    "র্ল": "j©",
    "র্শ": "k©",
    "র্ষ": "l©",
    "র্স": "m©",
    "র্হ": "n©",
    "ল্ক": "é",
    "ল্গ": "ê",
    "ল্ট": "ë",
    "ল্ড": "ì",
    "ল্প": "í",
    "ল্ফ": "î",
    "ল্ব": "j¦",
    "ল্ম": "j¥",
    "ল্য": "j¨",
    "ল্র": "j«",
    "ল্ল": "jø",
    "শ্চ": "ð",
    "শ্ন": "kœ",
    "শ্ব": "k¦",
    "শ্ম": "k¥",
    "শ্য": "k¨",
    "শ্র": "k«",
    "শ্ল": "kø",
    "ষ্ক": "®‹",
    "ষ্ট": "ó",
    "ষ্ঠ": "ô",
    "ষ্ণ": "ò",
    "ষ্প": "®ú",
    "ষ্ফ": "õ",
    "ষ্ম": "®§",
    "ষ্য": "l¨",
    "ষ্র": "l«",
    "স্ক": "¯‹",
    "স্খ": "ö",
    "স্ট": "÷",
    "স্ত": "¯—",
    "স্থ": "¯’",
    "স্ন": "mœ",
    "স্প": "¯ú",
    "স্ফ": "ù",
    "স্ব": "¯^",
    "স্ম": "¯§",
    "স্য": "m¨",
    "স্র": "m«",
    "স্ল": "¯­",
    "হ্ণ": "nè",
    "হ্ন": "ý",
    "হ্ম": "þ",
    "হ্য": "n¨",
    "হ্র": "n«",
    "হ্ল": "n¬",
    "রু": "i“",
    "রূ": "iƒ",
    "শু": "ï",
    "হু": "û",
    "হৃ": "ü"
}

const U2B_SINGLE: Record<string, string> = {
    "।": "|",
    "ঁ": "u",
    "ং": "s",
    "ঃ": "t",
    "অ": "A",
    "আ": "Av",
    "ই": "B",
    "ঈ": "C",
    "উ": "D",
    "ঊ": "E",
    "ঋ": "F",
    "এ": "G",
    "ঐ": "H",
    "ও": "I",
    "ঔ": "J",
    "ক": "K",
    "খ": "L",
    "গ": "M",
    "ঘ": "N",
    "ঙ": "O",
    "চ": "P",
    "ছ": "Q",
    "জ": "R",
    "ঝ": "S",
    "ঞ": "T",
    "ট": "U",
    "ঠ": "V",
    "ড": "W",
    "ঢ": "X",
    "ণ": "Y",
    "ত": "Z",
    "থ": "_",
    "দ": "`",
    "ধ": "a",
    "ন": "b",
    "প": "c",
    "ফ": "d",
    "ব": "e",
    "ভ": "f",
    "ম": "g",
    "য": "h",
    "র": "i",
    "ল": "j",
    "শ": "k",
    "ষ": "l",
    "স": "m",
    "হ": "n",
    "া": "v",
    "ি": "w",
    "ী": "x",
    "ু": "y",
    "ূ": "~",
    "ৃ": "…",
    "ে": "‡",
    "ৈ": "‰",
    "ো": "‡v",
    "ৌ": "‡Š",
    "্": "&",
    "ৎ": "r",
    "ৗ": "Š",
    "ড়": "o",
    "ঢ়": "p",
    "য়": "q",
    "০": "0",
    "১": "1",
    "২": "2",
    "৩": "3",
    "৪": "4",
    "৫": "5",
    "৬": "6",
    "৭": "7",
    "৮": "8",
    "৯": "9"
}

const MAX_SEQ_LENGTH = Object.keys(B2U_SEQ).reduce(
    (max, key) => Math.max(max, key.length),
    0,
)

const HASANTA = "\u09cd"
const CONSONANTS = new Set(
    "কখগঘঙচছজঝঞটঠডঢণতথদধনপফবভমযরলশষসহড়ঢ়য়ৎ".split(""),
)
const PRE_KARS = new Set(["\u09bf", "\u09c8", "\u09c7"])

function expand(
    text: string,
    table: Record<string, string>,
    maxLength: number,
) {
    let output = ""
    let index = 0

    while (index < text.length) {
        let matched: string | null = null
        const limit = Math.min(maxLength, text.length - index)

        for (let length = limit; length >= 1; length -= 1) {
            const key = text.slice(index, index + length)
            if (Object.prototype.hasOwnProperty.call(table, key)) {
                matched = key
                break
            }
        }

        if (matched !== null) {
            output += table[matched]
            index += matched.length
        } else {
            output += text[index]
            index += 1
        }
    }

    return output
}

function composeNukta(text: string) {
    return text
        .replace(/\u09a1\u09bc/g, "\u09dc")
        .replace(/\u09dd\u09bc/g, "\u09dd")
        .replace(/\u09af\u09bc/g, "\u09df")
}

function placePreKars(text: string) {
    let output = ""
    let index = 0

    while (index < text.length) {
        const char = text[index]

        if (
            PRE_KARS.has(char) &&
            index + 1 < text.length &&
            CONSONANTS.has(text[index + 1])
        ) {
            let next = index + 1
            next += 1

            while (
                next + 1 < text.length &&
                text[next] === HASANTA &&
                CONSONANTS.has(text[next + 1])
            ) {
                next += 2
            }

            output += text.slice(index + 1, next) + char
            index = next

            if (char === "\u09c7" && index < text.length) {
                if (text[index] === "\u09be") {
                    output = output.slice(0, -1) + "\u09cb"
                    index += 1
                } else if (text[index] === "\u09d7") {
                    output = output.slice(0, -1) + "\u09cc"
                    index += 1
                }
            }
        } else {
            output += char
            index += 1
        }
    }

    return output
}

function decodeNumericEntities(text: string) {
    return text
        .replace(/&#(\d+);/g, (_, value: string) =>
            String.fromCodePoint(Number(value)),
        )
        .replace(/&#x([0-9a-f]+);/gi, (_, value: string) =>
            String.fromCodePoint(parseInt(value, 16)),
        )
}

function looksLikeLegacyBijoy(text: string) {
    return LEGACY_MARKER.test(text) || /[A-Za-z][vw~_]/.test(text)
}

/** Convert Bijoy/SutonnyMJ ANSI text to Unicode Bangla. */
export function fromBijoy(value: string) {
    let text = expand(value, B2U_SEQ, MAX_SEQ_LENGTH)
    text = expand(text, B2U_SINGLE, 1)
    text = composeNukta(text)
    text = placePreKars(text)
    return text
}

// ---------------------------------------------------------------------------
// Unicode → Bijoy (SutonnyMJ / ANSI)
// ---------------------------------------------------------------------------

const MAX_U2B_SEQ_LENGTH = Object.keys(U2B_SEQ).reduce(
    (max, key) => Math.max(max, key.length),
    0,
)

const REPH_MARK = "\u00a9" // Bijoy glyph for রেফ (র্)

function splitOKar(text: string) {
    return text
        .replace(/\u09cc/g, "\u09c7\u09d7") // ৌ → ে + ৗ
        .replace(/\u09cb/g, "\u09c7\u09be") // ো → ে + া
}

function withdrawPreKars(text: string) {
    let output = ""
    let index = 0

    while (index < text.length) {
        const char = text[index]

        if (PRE_KARS.has(char)) {
            let position = output.length
            if (position > 0 && CONSONANTS.has(output[position - 1])) {
                position -= 1
                while (
                    position - 2 >= 0 &&
                    output[position - 1] === HASANTA &&
                    CONSONANTS.has(output[position - 2])
                ) {
                    position -= 2
                }
            }
            output = output.slice(0, position) + char + output.slice(position)
        } else {
            output += char
        }

        index += 1
    }

    return output
}

function swapReph(text: string) {
    let output = ""
    let index = 0

    while (index < text.length) {
        if (
            text[index] === "\u09b0" &&
            text[index + 1] === HASANTA &&
            CONSONANTS.has(text[index + 2])
        ) {
            output += text[index + 2] + REPH_MARK
            index += 3
        } else {
            output += text[index]
            index += 1
        }
    }

    return output
}

/** Convert Unicode Bangla to Bijoy/SutonnyMJ ANSI text. */
export function toBijoy(value: string) {
    let text = composeNukta(value)
    text = splitOKar(text)
    text = withdrawPreKars(text)
    text = swapReph(text)
    text = expand(text, U2B_SEQ, MAX_U2B_SEQ_LENGTH)
    text = text.replace(/\u09cd\u09b0/g, "\u00ab")
    text = expand(text, U2B_SINGLE, 1)
    return text
}

/**
 * Convert a Bangla text value to Bijoy (SutonnyMJ) for display and editing.
 *
 * The project shows all Bangla in SutonnyMJ, which only renders Bijoy/ANSI
 * text. Values already in Bijoy are returned unchanged; Unicode parts
 * (including mixed values) are converted.
 */
export function toBanglaBijoy(value?: string | null) {
    if (!value) return ""
    const text = decodeNumericEntities(value)
    return BENGALI_CHAR.test(text) ? toBijoy(text) : text
}

/**
 * Convert a Bangla text value to Unicode.
 *
 * Already-Unicode values are returned unchanged, so this is safe to apply
 * to every Bangla field. Empty/null values return an empty string.
 */
export function toBanglaUnicode(
    value?: string | null,
    options?: { force?: boolean },
) {
    if (!value) return ""

    const text = decodeNumericEntities(value)
    if (BENGALI_CHAR.test(text)) return text
    if (options?.force || looksLikeLegacyBijoy(text)) return fromBijoy(text)
    return text
}
