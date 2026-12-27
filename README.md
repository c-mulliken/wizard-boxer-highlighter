# Wizard Boxer Highlighter

A Chrome extension that highlights passages that look AI-generated as you browse. It runs a small linear classifier
entirely on your machine: no account, no server, and page text never leaves the browser.

![A Thoreau passage left unmarked and an AI-written passage highlighted, with the extension popup open](docs/screenshot.png)

**Scores are not proof of authorship.** The model picks up on word choice and punctuation. It misses plenty of AI text
and sometimes flags human writing. Please don't use it to accuse anyone.

The model is the bag-of-words detector from [Wizard Boxer](https://github.com/benjamin-recht/wizard-boxer) by Benjamin
Recht, described in [The Five Boxing Wizards Jump Quickly](https://www.argmin.net/p/the-five-boxing-wizards-jump-quickly).
This is an independent project, not affiliated with or endorsed by him.

## Install

1. Download this repository (*Code > Download ZIP*, then unzip) or clone it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.
4. Reload any tabs that were already open.

## Use

Pages are scanned automatically; you can turn that off in the popup and scan on demand. Hover over a highlight to see
its score and the words that raised it most.

- **Orange:** score of 0.91 or higher.
- **Yellow:** a lower score that the sensitivity slider still lets through.

The slider sets the lowest score that gets highlighted:

| Lowest score | AI passages caught | Human passages wrongly flagged |
|---|---|---|
| 0.98 | 32% | 0 of 4,002 |
| 0.91 | 57% | 0 of 4,002 |
| **0.66 (default)** | 82% | 8 of 4,002 |
| 0.50 | 86% | 20 of 4,002 |
| 0.30 | 86% | 56 of 4,002 |

These are rough. They come from 100-word passages: only 44 AI-written ones, taken from the sample pairs in the Wizard
Boxer repository, and 4,002 human ones from pre-2022 Hacker News comments. The upstream repository has much larger
evaluations on whole documents.

## Limits

- English only.
- Neighbouring paragraphs are merged to about 100 words where possible. Passages under 50 words are never scored.
- Not read: code, forms, navigation, embedded frames, shadow DOM, and single blocks of text over 1,500 words.
- Lightly AI-edited human writing often scores low.

## How it works

`extension/classifier.js` reimplements the model's text cleanup, TF-IDF features (word 1-2 grams and character 3-5
grams) and logistic regression. Its 2.46 million weights are quantized into a 25 MB file, `extension/model/weights.bin`.
On 904 test texts its probabilities were within 0.0002 of scikit-learn's.

`content.js` finds and marks passages, and `background.js` holds the model and scores them.

### Rebuilding the weights

Needs Node and Python with scikit-learn 1.8 or later. Download `v3_r1_bow.joblib` from the
[Wizard Boxer v0.3.1 release](https://github.com/benjamin-recht/wizard-boxer/releases/tag/v0.3.1), then:

```sh
mkdir out
python tools/export_weights.py v3_r1_bow.joblib out
node tools/build_model.mjs out
```

`node tools/parity.mjs ref.json` compares the result with scikit-learn, where `ref.json` holds
`{"texts": [...], "p": [...]}` with scikit-learn's probabilities for the same texts.

### Packaging

`tools/package.sh` writes the Chrome Web Store upload to `dist/`. Store artwork is in `docs/store/`.

## Privacy

Page text is processed on your machine and never sent anywhere. See the [privacy policy](PRIVACY.md).

## License

[MIT](LICENSE). The model weights are derived from Wizard Boxer, © 2026 Benjamin Recht, also
[MIT](extension/model/LICENSE).
