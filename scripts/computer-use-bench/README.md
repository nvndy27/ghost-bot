# Click benchmark

Shows a model a picture of an app window and asks where one control is. The result decides whether Computer use offers that
model for clicking (90 of 100 or more, and "not there" right 18 of 20 times), for looking only (70 to 89), or not at all.

```
node scripts/computer-use-bench/make-cases.ts bench-pictures
node scripts/computer-use-bench/run.ts --cases bench-pictures --provider claude --model sonnet --coords pixel --pilot --live
node scripts/computer-use-bench/run.ts --cases bench-pictures --provider claude --model sonnet --coords pixel --live
```

Providers are `claude`, `codex` and `antigravity`, each through the CLI that is signed in on this computer. **`--live` uses your
plan's quota**: 120 questions with a picture, 12 with `--pilot`. Without it the command only says what it would send. Run the
pilot with `--coords pixel` and `--coords norm1000` and keep the one that hits more. A run that breaks off goes on where it was.

The pictures are drawn, so every place is known exactly. They are easier than real apps: for a result near a limit, add your own
pictures to `cases.json`. Pictures and results stay out of the repository.
