# Сторонние компоненты и лицензии

Собственный код и документация Voice Live распространяются по [MIT](../LICENSE). Это не меняет условия сторонних пакетов, движков, голосовых моделей и их обучающих данных.

## Зависимости этапа 1

Устанавливаются как обычные npm-зависимости бандла `dsh-voice-live-tts@0.1.0`; исходники и веса в репозиторий не копируются.

| Компонент | Версия | Лицензия | Назначение / источник |
|---|---|---|---|
| `sherpa-onnx-node` | 2.0.4 | Apache-2.0 | Node-обёртка инференса TTS; [npm](https://www.npmjs.com/package/sherpa-onnx-node), [k2-fsa/sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) |
| `sherpa-onnx-win-x64` | 2.0.4 | Apache-2.0 | Платформенный аддон для Windows x64; содержит sherpa-onnx и ONNX Runtime |
| ONNX Runtime внутри платформенного аддона | 1.28.2 (сообщает `onnxruntimeVersion`) | MIT | Исполнение ONNX-модели; [microsoft/onnxruntime](https://github.com/microsoft/onnxruntime) |
| `piper-phonemize-node` | 1.6.1 | GPL-3.0-or-later | Перевод русского текста в фонемы; [npm](https://www.npmjs.com/package/piper-phonemize-node) |
| `piper-phonemize-win-x64` | 1.6.1 | GPL-3.0-or-later | Платформенный аддон фонемизатора; содержит данные espeak-ng, распространяемые в составе зависимости |

`package-lock.json` фиксирует разрешённые версии и целостность tarball-ов. `node_modules` в репозиторий не входит. Пакеты для других платформ перечислены в lock-файле как optional-зависимости, но на Windows x64 устанавливаются только `*-win-x64`.

## Этап 2: локальное распознавание речи

- `sherpa-onnx-node@2.0.4` и `sherpa-onnx-win-x64@2.0.4` — Apache-2.0, уже перечислены выше.
- **GigaAM v4 Ru-En NeMo Transducer with punctuation, int8** — русская ASR-модель Sber GigaAM, распространяемая под MIT (в архиве `LICENSE`: Copyright (c) 2026 Giga), конвертированная в sherpa-onnx и опубликованная в официальном релизе `k2-fsa/sherpa-onnx` `asr-models`: `sherpa-onnx-nemo-transducer-punct-giga-am-v4-ru-en-2026-11-28.tar.bz2`, 166 999 918 байт, SHA-256 `e4221f872c942dd8b552df3c855eb7a7a01ab11893a0aceae7578bef2b5b2b23`. В кэш распаковываются `encoder.int8.onnx`, `decoder.onnx`, `joiner.onnx`, `tokens.txt`; размеры и SHA-256 закреплены в `packages/voice-live/assets/stt-models.json`. Модель заменила Whisper base, который ошибочно распознавал русские имена и обычные команды. Веса не коммитятся.
- **Whisper large-v3-turbo Russian Code-Switching, CT2 int8** — рекомендуемый точный вариант, который пользователь выбирает карточкой при первой установке. Производная [`coriollon/whisper-large-v3-turbo-russian-codeswitch`](https://huggingface.co/coriollon/whisper-large-v3-turbo-russian-codeswitch), закреплённая ревизия `bf64d2a976a268e35041f74233f889f951f0f676`, лицензия Apache-2.0 по карточке модели. Автор описывает LoRA-дообучение для русской речи с английскими техническими терминами; приведённая им оценка WER 9,08% и точность терминов 74,26% относится к его собственному бенчмарку и не является гарантией для голоса пользователя. Скачиваются пять файлов из `ct2_int8_float16/`: `model.bin` (814 054 531 байт, SHA-256 `c7d582e058485b7d5d4572afad105127a3d82e85bb0bf91bf8f91f05fc15c4e2`), `config.json`, `preprocessor_config.json`, `tokenizer.json`, `vocabulary.json`; общий размер 819 108 016 байт. Размеры и SHA-256 закреплены в [`packages/voice-live/assets/codeswitch-models.json`](../packages/voice-live/assets/codeswitch-models.json). Веса в репозиторий не входят; при выборе GigaAM они не скачиваются. GigaAM v4 остаётся быстрым переключаемым вариантом.
- **Python-зависимости точного STT** устанавливаются плагином автоматически в отдельный `%USERPROFILE%\.dsh\voice-live\stt\runtime\venv`: `faster-whisper==1.2.1` (MIT), `ctranslate2==4.9.4` (MIT), `numpy==2.5.5` (BSD-3-Clause) и их транзитивные зависимости, разрешаемые pip (в том числе `tokenizers` Apache-2.0, `onnxruntime` MIT, `huggingface-hub` Apache-2.0, `av` BSD-3-Clause). Плагин сам не распространяет эти пакеты; их лицензии доступны в установленных дистрибутивах. Обёртка `python/stt_worker.py` — собственный код Voice Live под MIT. Нужен установленный системный Python 3.12; путь можно задать `DSH_VOICE_LIVE_PYTHON`.
- Запись звука выполняет браузер по явному нажатию кнопки; аудио передаётся только локальному Host DSH и не отправляется в сеть.

## Этап 3A: wake-word (каркас)

Потоковая модель `sherpa-onnx-streaming-zipformer-small-ru-vosk-int8-2025-08-16` (Zipformer Small, int8) из релиза `k2-fsa/sherpa-onnx` `asr-models`, исходно `alphacep/vosk-model-small-streaming-ru`. Архив: 24 110 855 байт, SHA-256 `6ba68a01ff3c5445aaf2d61e9b97b026f1149dcc9049d11af3f44f55176341d8`; распаковываются `encoder.int8.onnx`, `decoder.onnx`, `joiner.int8.onnx`, `tokens.txt`. Точные размеры и SHA-256 — в `packages/voice-live/assets/wake-models.json`. Плагин скачивает и проверяет модель при активации и использует её только для лёгкого детектирования wake-word в потоке; текст команды после паузы распознаёт выбранный STT (Whisper RU-EN или GigaAM v4). До публикации необходимо отдельно проверить и указать лицензию исходных весов Vosk; Apache-2.0 относится к рантайму sherpa-onnx, а не автоматически к весам.

Silero VAD: `silero_vad.onnx`, 1 807 522 байта, SHA-256 `a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28`, источник `snakers4/silero-vad` (MIT), закреплённая копия `huggingface.co/csukuangfj/vad` revision `fba88cd2e921609e7675c3aaf51e0b9b295da4bc`, манифест `packages/voice-live/assets/vad-models.json`. Если файл уже есть в проверенном кэше DSH и совпадает по размеру и SHA-256, плагин использует его без скачивания. Native-вызовы Silero входят в `sherpa-onnx-node@2.0.4`.

### Примечание о GPL

Фонемизатор — отдельная GPL-зависимость. Собственные файлы Voice Live лицензированы MIT и совместимы с GPL, но при распространении установленного комплекта необходимо соблюдать GPL-3.0-or-later для `piper-phonemize-node` и его платформенного аддона: предоставлять соответствующий исходный код и уведомления. Ссылки на исходники и тексты лицензий находятся в самих npm-пакетах. Это техническая сводка, а не юридическая консультация.

## Голосовые модели

Архивы и модели не входят в npm-пакет и не коммитятся. Они скачиваются в `%USERPROFILE%\.dsh\voice-live\tts` только после сверки с манифестом [`assets/models.json`](../packages/voice-live-tts/assets/models.json).

| Голос | Архив k2-fsa / sherpa-onnx | SHA-256 архива | Датасет и лицензия |
|---|---|---|---|
| `dmitri` | `vits-piper-ru_RU-dmitri-medium-int8.tar.bz2`, 21 129 441 байт | `7636793307f634ce54c6e65528a91a61683114f1a6635a08caf64ba6c54e6a63` | [OHF-Voice / NabuCasa voice-datasets](https://github.com/OHF-Voice/voice-datasets), CC0; карточка `MODEL_CARD` в архиве |
| `denis` | `vits-piper-ru_RU-denis-medium-int8.tar.bz2`, 21 058 905 байт | `d710e29eb7854c42461d16d65d3cef753cc559639ca75806edc75ba71f23af66` | Тот же репозиторий датасетов, CC0; карточка `MODEL_CARD` в архиве |

Обе модели происходят из репозитория [`rhasspy/piper-voices`](https://huggingface.co/rhasspy/piper-voices), раздел `ru/ru_RU/{dmitri,denis}/medium`. Его карточка на Hugging Face указывает лицензию MIT; карточки конкретных голосов отдельно фиксируют лицензию обучающего датасета CC0. Русские голоса `irina` (лицензия датасета не указана) и `ruslan` (CC BY-NC-SA 4.0) в поставку не включены.

## Компоненты DSH

Платформа DSH `0.3.0-rc.2` и её встроенные пакеты (`dsh-text-to-speech`, `dsh-read-aloud`, `dsh-client-ui-read-aloud` и другие) используются по своим лицензиям (MIT) и не копируются в этот репозиторий. Патч Voice Live только добавляет строки композиции, ссылающиеся на уже установленные пакеты.

## Обновление списка

При изменении зависимостей, голосов или источника загрузки обновляйте этот файл, `assets/models.json`, `package-lock.json` и ADR. Для нового голоса проверяйте лицензию и датасета, и самих весов; наличие файла в публичном релизе k2-fsa не заменяет проверку лицензии.
