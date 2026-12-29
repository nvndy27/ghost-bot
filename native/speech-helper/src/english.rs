//! Kokoro reads through a word list and says nothing at all for a word that is not in it: "GitHub" or "CLI" would be missing from the sentence.
//! Here every such word becomes words that are in the list.
use std::collections::HashSet;
use std::path::Path;

pub struct WordList(HashSet<String>);

/// Said another way than their letters, or their parts, would tell.
const AS: [(&str, &str); 14] = [
    ("json", "jason"),
    ("yaml", "yam all"),
    ("readme", "read me"),
    ("config", "con fig"),
    ("configs", "con figs"),
    ("kubernetes", "cooper net ease"),
    ("sudo", "sue do"),
    ("gui", "gooey"),
    ("kokoro", "coco row"),
    ("vscode", "V S code"),
    ("nginx", "engine X"),
    ("postgres", "post gress"),
    ("oauth", "oh auth"),
    ("wifi", "why fie"),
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
    pub fn open(file: &Path) -> Option<Self> {
        let text = std::fs::read_to_string(file).ok()?;
        Some(Self(text.lines().filter_map(|line| line.split(' ').next()).map(str::to_string).collect()))
    }
    fn has(&self, word: &str) -> bool {
        self.0.contains(&word.to_lowercase())
    }

    pub fn spoken(&self, text: &str) -> String {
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
        if self.has(word) && !(word.len() > 1 && word.len() <= 3 && word.chars().all(|c| c.is_ascii_uppercase()) && word != "OK") {
            return out.push(word.into());
        }
        if let Some((_, words)) = AS.iter().find(|(from, _)| word.eq_ignore_ascii_case(from)) {
            return out.extend(words.split(' ').map(str::to_string));
        }
        if let Some((base, end)) = word.split_once('\'') {
            self.say(base, out);
            if self.has(&format!("'{end}")) {
                out.push(format!("'{end}"));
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
            return self.say(&letters[cut..].iter().collect::<String>(), out);
        }
        if letters.iter().all(char::is_ascii_digit) {
            return number(word, out);
        }
        if !word.is_ascii() {
            return self.say(&letters.iter().filter_map(|c| plain(*c)).collect::<String>(), out);
        }
        let vowels = letters.iter().any(|c| "aeiouyAEIOUY".contains(*c));
        if letters.iter().all(|c| c.is_uppercase()) || !vowels || letters.len() <= 3 {
            return out.extend(letters.iter().map(char::to_string));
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
        out.extend(found.into_iter().rev());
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

    #[test]
    fn no_word_is_left_out() {
        let known = "open the git hub local host type script typescript i'm on 's a read me and it build front end c l i p r is done";
        let list = WordList(known.split(' ').map(str::to_string).collect());
        for (text, said) in [
            ("Open the GitHub CLI, on localhost.", "Open the Git Hub C L I, on local host."),
            ("I’m done: the PR's build is on.", "I'm done: the P R 's build is on."),
            ("README.md", "read me dot m d"),
            ("open `src/frontend_a`", "open s r c front end a"),
            ("42 on 3.5 and 1,200 is 1, 2", "forty two on three point five and one thousand two hundred is one, two"),
            ("TypeScript 007 & 100%", "TypeScript zero zero seven and one hundred percent"),
            ("Đỗ", "D o"),
        ] {
            assert_eq!(list.spoken(text), said);
        }
    }
}
