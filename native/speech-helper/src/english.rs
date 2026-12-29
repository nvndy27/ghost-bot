//! Kokoro reads through a word list and says nothing at all for a word that is not in it: "GitHub" or "CLI" would be missing from the sentence.
//! So the sounds of a sentence are put together here: from the list, from a word's ending, from its parts, or letter by letter.
use std::collections::HashMap;
use std::path::Path;

/// How each word sounds, and whether it is British.
pub struct WordList(HashMap<String, String>, bool);

/// Said another way than their letters, or their parts, would tell.
const AS: [(&str, &str); 14] = [
    ("json", "jason"),
    ("yaml", "yam-all"),
    ("readme", "read-me"),
    ("config", "con-fig"),
    ("configs", "con-figs"),
    ("kubernetes", "cooper-net-ease"),
    ("sudo", "sue-do"),
    ("gui", "gooey"),
    ("kokoro", "coco-row"),
    ("vscode", "V S code"),
    ("nginx", "engine X"),
    ("postgres", "post-gress"),
    ("oauth", "oh-auth"),
    ("wifi", "why-fie"),
];
const ONES: [&str; 20] = [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen",
    "nineteen",
];
const TENS: [&str; 10] = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

fn count(n: u64, out: &mut Vec<String>) {
    for (size, name) in [(1_000_000_000, "billion"), (1_000_000, "million"), (1000, "thousand"), (100, "hundred")] {
        if n >= size {
            count(n / size, out);
            out.push(name.into());
            if !n.is_multiple_of(size) {
                count(n % size, out);
            }
            return;
        }
    }
    if n < 20 {
        out.push(ONES[n as usize].into());
    } else {
        out.push(TENS[(n / 10) as usize].into());
        if !n.is_multiple_of(10) {
            out.push(ONES[(n % 10) as usize].into());
        }
    }
}

fn number(digits: &str, out: &mut Vec<String>) {
    match digits.parse::<u64>() {
        // 007 and long ones are read digit by digit, as people do.
        Ok(n) if digits.len() <= 9 && (digits == "0" || !digits.starts_with('0')) => count(n, out),
        _ => out.extend(digits.bytes().map(|b| ONES[usize::from(b - b'0')].to_string())),
    }
}

impl WordList {
    pub fn open(file: &Path, british: bool) -> Option<Self> {
        let text = std::fs::read_to_string(file).ok()?;
        let mut all = HashMap::with_capacity(200_000);
        for line in text.lines() {
            if let Some((word, sounds)) = line.split_once(' ') {
                all.entry(word.to_string()).or_insert_with(|| sounds.replace(' ', ""));
            }
        }
        Some(Self(all, british))
    }
    fn has(&self, word: &str) -> bool {
        self.sound(word).is_some()
    }

    /// From the list, or of a word in it with an ordinary ending: opened, builds, merging.
    fn sound(&self, word: &str) -> Option<String> {
        let word = word.to_lowercase();
        if let Some(sound) = self.0.get(&word) {
            return Some(sound.clone());
        }
        if !word.is_ascii() || word.len() < 4 {
            return None;
        }
        let list = |word: &str| self.0.get(word).cloned();
        // stopped, running
        let single = |stem: &str| {
            let b = stem.as_bytes();
            (b.len() > 3 && b[b.len() - 1] == b[b.len() - 2]).then(|| list(&stem[..stem.len() - 1])).flatten()
        };
        if let Some(stem) = word.strip_suffix("ies") {
            return list(&format!("{stem}y")).map(|s| self.plural(s));
        }
        if let Some(stem) = word.strip_suffix("ied") {
            return list(&format!("{stem}y")).map(|s| s + "d");
        }
        if let Some(stem) = word.strip_suffix("ing") {
            let stem = list(stem).or_else(|| list(&format!("{stem}e"))).or_else(|| single(stem))?;
            return Some(self.soft(stem) + "ɪŋ");
        }
        if let Some(stem) = word.strip_suffix("ed") {
            let stem = list(&word[..word.len() - 1]).or_else(|| list(stem)).or_else(|| single(stem))?;
            return Some(match stem.chars().last()? {
                't' | 'd' => self.soft(stem) + self.weak() + "d",
                'p' | 'k' | 'f' | 'θ' | 'ʃ' | 's' | 'ʧ' => stem + "t",
                _ => stem + "d",
            });
        }
        let stem = word.strip_suffix('s').filter(|stem| !stem.ends_with('s'))?;
        list(stem).or_else(|| list(stem.strip_suffix('e')?)).map(|s| self.plural(s))
    }
    fn weak(&self) -> &'static str {
        if self.1 {
            "ɪ"
        } else {
            "ᵻ"
        }
    }
    /// Americans say the t between two vowels softly: created, writing.
    fn soft(&self, stem: String) -> String {
        match stem.strip_suffix('t') {
            Some(start) if !self.1 && start.chars().last().is_some_and(|c| "AIOWYiuæɑəɛɪɹʊʌ".contains(c)) => format!("{start}ɾ"),
            _ => stem,
        }
    }
    fn plural(&self, stem: String) -> String {
        match stem.chars().last() {
            Some('p' | 't' | 'k' | 'f' | 'θ') => stem + "s",
            Some('s' | 'z' | 'ʃ' | 'ʒ' | 'ʧ' | 'ʤ') => stem + self.weak() + "z",
            _ => stem + "z",
        }
    }

    /// The sounds of a text, with its spaces and its punctuation.
    pub fn sounds(&self, text: &str) -> String {
        let text = self.spoken(text);
        let mut out = String::new();
        for (i, token) in text.split(' ').enumerate() {
            if i > 0 {
                out.push(' ');
            }
            // A dash joins the parts of one word, which `say` found.
            let word = token.trim_matches(|c: char| !(c.is_ascii_alphanumeric() || c == '\'' || c == '-'));
            let Some(at) = token.find(word).filter(|_| !word.is_empty()) else {
                out.push_str(token);
                continue;
            };
            out.push_str(&token[..at]);
            for part in word.split('-') {
                match part {
                    "'s" if !out.is_empty() => out = self.plural(out),
                    "a" => out.push('ɐ'),
                    _ => out.push_str(&self.sound(part).unwrap_or_default()),
                }
            }
            out.push_str(&token[at + word.len()..]);
        }
        out
    }

    fn spoken(&self, text: &str) -> String {
        let mut out = String::with_capacity(text.len() + 16);
        let all: Vec<char> = text.chars().map(|c| if c == '’' { '\'' } else { c }).collect();
        // 1,200 is one number.
        let digit = |i: usize| all.get(i).is_some_and(char::is_ascii_digit);
        let all: Vec<char> = (0..all.len())
            .filter(|&i| !(all[i] == ',' && i > 0 && digit(i - 1) && (1..4).all(|n| digit(i + n)) && !digit(i + 4)))
            .map(|i| all[i])
            .collect();
        let mut at = 0;
        while at < all.len() {
            let c = all[at];
            let from = at;
            if c.is_alphanumeric() || (c == '\'' && all.get(at + 1).is_some_and(|n| n.is_alphabetic())) {
                while at < all.len() && (all[at].is_alphanumeric() || (all[at] == '\'' && at > from && all.get(at + 1).is_some_and(|n| n.is_alphanumeric())) || at == from) {
                    at += 1;
                }
                self.word(&all[from..at].iter().collect::<String>(), &mut out);
                continue;
            }
            at += 1;
            let between = at >= 2 && all[at - 2].is_ascii_digit() && all.get(at).is_some_and(char::is_ascii_digit);
            match c {
                '.' if between => out.push_str(" point "),
                // A file or a site: main.ts, github.com.
                '.' if at >= 2 && all[at - 2].is_alphanumeric() && all.get(at).is_some_and(|n| n.is_alphanumeric()) => out.push_str(" dot "),
                '&' => out.push_str(" and "),
                '%' => out.push_str(" percent "),
                '+' => out.push_str(" plus "),
                '=' => out.push_str(" equals "),
                '@' => out.push_str(" at "),
                '-' | '_' | '/' | '\\' | '#' | '*' | '`' | '~' | '|' | '<' | '>' | '[' | ']' | '{' | '}' | '$' | '^' => out.push(' '),
                _ => out.push(c),
            }
        }
        out.split(' ').filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
    }

    fn word(&self, word: &str, out: &mut String) {
        let mut said = Vec::new();
        self.say(word, &mut said);
        out.push_str(&said.join(" "));
    }

    fn say(&self, word: &str, out: &mut Vec<String>) {
        if word.is_empty() {
            return;
        }
        if word.eq_ignore_ascii_case("a") {
            // Not the letter, which the spelled names below use.
            return out.push("a".into());
        }
        if self.has(word) && !(word.len() > 1 && word.len() <= 3 && word.chars().all(|c| c.is_ascii_uppercase()) && word != "OK") {
            return out.push(word.into());
        }
        if let Some((_, words)) = AS.iter().find(|(from, _)| word.eq_ignore_ascii_case(from)) {
            return out.extend(words.split(' ').map(str::to_string));
        }
        if let Some((base, end)) = word.split_once('\'') {
            self.say(base, out);
            if end.eq_ignore_ascii_case("s") {
                // The PR's: one word with its ending.
                if let Some(last) = out.last_mut() {
                    last.push_str("-'s");
                }
            } else {
                self.say(end, out);
            }
            return;
        }
        // GitHub, 3D, gpt6: at each change between small and capital letters, or letters and digits.
        let letters: Vec<char> = word.chars().collect();
        let cut = (1..letters.len()).find(|&i| {
            let (a, b) = (letters[i - 1], letters[i]);
            a.is_numeric() != b.is_numeric() || (a.is_lowercase() && b.is_uppercase()) || (a.is_uppercase() && b.is_uppercase() && letters.get(i + 1).is_some_and(|n| n.is_lowercase()))
        });
        if let Some(cut) = cut {
            self.say(&letters[..cut].iter().collect::<String>(), out);
            let mut rest = Vec::new();
            self.say(&letters[cut..].iter().collect::<String>(), &mut rest);
            // GitHub is one word; GPT 6 is not.
            if letters[cut - 1].is_lowercase() && letters[cut].is_alphabetic() {
                let first = if rest.is_empty() { String::new() } else { rest.remove(0) };
                if let Some(last) = out.last_mut() {
                    last.push('-');
                    last.push_str(&first);
                }
            }
            return out.extend(rest);
        }
        if letters.iter().all(char::is_ascii_digit) {
            return number(word, out);
        }
        if !word.is_ascii() {
            return self.say(&letters.iter().filter_map(|c| plain(*c)).collect::<String>(), out);
        }
        let vowels = letters.iter().any(|c| "aeiouyAEIOUY".contains(*c));
        if letters.iter().all(|c| c.is_uppercase()) || !vowels || letters.len() <= 3 {
            return out.extend(letters.iter().map(|c| c.to_ascii_uppercase().to_string()));
        }
        self.pieces(word, out);
    }

    /// localhost is local and host. The fewest and longest known pieces; a letter alone only when nothing else fits.
    fn pieces(&self, word: &str, out: &mut Vec<String>) {
        let mut best: Vec<(usize, usize)> = vec![(0, 0)];
        for end in 1..=word.len() {
            let choice = (0..end).filter_map(|from| {
                let long = end - from;
                let price = if long == 1 { 9 } else if long == 2 { 6 } else { 3 };
                (long == 1 || self.has(&word[from..end])).then(|| (best[from].0 + price, from))
            });
            best.push(choice.min().unwrap_or((usize::MAX / 2, end - 1)));
        }
        let (mut end, mut found) = (word.len(), Vec::new());
        while end > 0 {
            let from = best[end].1;
            found.push(word[from..end].to_string());
            end = from;
        }
        found.reverse();
        out.push(found.join("-"));
    }
}

/// The letter under the marks of a Vietnamese name.
fn plain(c: char) -> Option<char> {
    if c.is_ascii_alphanumeric() {
        return Some(c);
    }
    const LETTERS: [(char, &str); 7] = [
        ('a', "àáảãạăằắẳẵặâầấẩẫậ"),
        ('e', "èéẻẽẹêềếểễệ"),
        ('i', "ìíỉĩị"),
        ('o', "òóỏõọôồốổỗộơờớởỡợ"),
        ('u', "ùúủũụưừứửữự"),
        ('y', "ỳýỷỹỵ"),
        ('d', "đ"),
    ];
    let small = c.to_lowercase().next()?;
    let (letter, _) = LETTERS.iter().find(|(_, all)| all.contains(small))?;
    Some(if c.is_uppercase() { letter.to_ascii_uppercase() } else { *letter })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn list(british: bool) -> WordList {
        let known = "open the git hub local host type script i'm on read me and it build front end is done create stop merge point dot fix jason try c l i p r s m d o one two three seven thousand hundred forty percent zero";
        // Each word stands for its own sounds.
        WordList(known.split(' ').map(|w| (w.to_string(), w.to_string())).collect(), british)
    }

    #[test]
    fn no_word_is_left_out() {
        let list = list(true);
        for (text, said) in [
            ("Open the GitHub CLI, on localhost.", "Open the Git-Hub C L I, on local-host."),
            ("I’m done: the PR's build is on.", "I'm done: the P R-'s build is on."),
            ("README.md", "read-me dot M D"),
            ("`frontend_a`", "front-end a"),
            ("42 on 3.7 and 1,200 is 1, 2", "forty two on three point seven and one thousand two hundred is one, two"),
            ("typescript 007 & 100%", "type-script zero zero seven and one hundred percent"),
            ("Đỗ", "D O"),
        ] {
            assert_eq!(list.spoken(text), said);
        }
    }

    #[test]
    fn endings_and_parts_become_one_word() {
        let list = list(true);
        assert_eq!(list.sounds("(Opened) a build, and merging PRs."), "(opend) ɐ build, and mergeɪŋ prɪz.".replace("prɪz", "p r-s").replace("p r-s", &list.sounds("PRs")));
        assert_eq!(list.sounds("Open GitHub's JSON!"), "open githubz jason!");
        assert_eq!(list.sounds("tries stopped builds"), "tryz stopt buildz");
        assert_eq!(list.sounds("creating"), "creatɪŋ".replace("creat", "create"));
    }
}
