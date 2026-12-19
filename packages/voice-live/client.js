/* Voice Live MVP: push-to-talk button, visible recording/preparation state and reply playback. */
window.__ModuleLoader__.load({
  id: 'dsh-voice-live',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'voice-live'
    const BASE = '/voice-live'
    const dict = {
      ru: {
        talk: 'Говорить', stop: 'Стоп', recording: 'Идёт запись…', uploading: 'Распознаю речь…',
        transcribing: 'Распознаю…', thinking: 'Думаю…', working: 'Работаю…', synthesizing: 'Готовлю озвучку ответа…', speaking: 'Озвучиваю ответ…',
        sent: 'Команда: «{text}»', stopVoice: 'Остановить звук', preparing: 'Модель распознавания речи: {percent}%', loading: 'Загружаю модель распознавания…',
        wakePreparing: 'Детектор слова: {percent}%', wakeLoading: 'Загружаю детектор слова…', wakeRetry: 'Повторить детектор',
        vadPreparing: 'Silero VAD: {percent}%', vadLoading: 'Готовлю Silero VAD…', vadRetry: 'Повторить VAD',
        listenWake: 'Слушать «{word}»', listenHere: 'Слушать здесь', listenHereFull: 'Слушать «{word}» в этой вкладке', stopWake: 'Стоп прослушивание', listeningWake: 'Слушаю «{word}»…', wakeCommand: 'Слушаю команду…', wakeHeard: 'Услышан «{keyword}»', wakeRest: 'Остаток фразы: «{text}»',
        wakeBoundElsewhere: 'Голос привязан к другой вкладке', wakeBoundHere: 'Голос привязан к этой вкладке', wakeStarting: 'Привязываю голос к вкладке…',
        wakeNoMic: 'Не удалось включить прослушивание: {message}',
        settingsOpen: 'Настройки', settingsTitle: 'Настройки Voice Live', settingsSubtitle: 'Голос, распознавание речи, микрофон и тайминги постоянного прослушивания.', closePopup: 'Закрыть окно настроек', later: 'Позже',
        keywordLabel: 'Ключевое слово', aliasesLabel: 'Алиасы через запятую', saveSettings: 'Сохранить', saving: 'Сохраняю…', savedSettings: 'Настройки сохранены', cancelEdit: 'Отмена',
        volumeLabel: 'Громкость', rateLabel: 'Скорость речи', micLabel: 'Микрофон', defaultMic: 'По умолчанию', micOption: 'Микрофон {n}',
        voiceLabel: 'Голос озвучки', voiceDmitri: 'Дмитрий', voiceDenis: 'Денис', voiceHint: 'Локальный русский голос',
        sttEngineLabel: 'Распознавание речи', sttCodeswitch: 'Whisper RU-EN', sttCodeswitchShort: 'Точно, с английскими терминами',
        sttGigaam: 'GigaAM v4', sttGigaamShort: 'Быстро, для русского',
        chooseModelStatus: 'Выберите модель распознавания речи',
        onboardingTitle: 'Выберите, какая модель будет слушать твой голос', chooseModelTrigger: 'Выбрать модель',
        onboardingIntro: 'Доступны два локальных варианта. Пока ты не выберешь, модель не скачивается. Позже её можно сменить в настройках.',
        preferredBadge: 'Рекомендуем для смешанной речи', fastBadge: 'Самая быстрая',
        codeswitchSummary: 'Whisper для русской речи с техническими англицизмами. Сохраняет GitHub, Python и Chrome латиницей.',
        codeswitchMeta: 'Скорость: около 4–5 с на короткую команду • Загрузка: ~819 МБ • Python-окружение плагин установит сам • Apache-2.0',
        gigaamSummary: 'Лёгкая модель для быстрых русских команд. Английские слова может передавать кириллицей: «пайтан» вместо Python.',
        gigaamMeta: 'Скорость: почти мгновенно • Загрузка: ~167 МБ • Отдельный Python не нужен • MIT',
        installChosenModel: 'Выбрать и установить', installingModel: 'Сохраняю выбор…', onboardingFootnote: 'После выбора начнётся автоматическая загрузка; прогресс появится здесь. Интернет понадобится только для подготовки модели.',
        modelSaved: 'Выбор сохранён. Начинаю подготовку выбранной модели…',
        sttEngineHint: 'Whisper RU-EN специализирован для русской речи с английскими терминами, но думает дольше. GigaAM быстрее, однако английские слова может писать кириллицей. Смена движка перезапускает строку плагина; всё необходимое скачивается и устанавливается автоматически.',
        phraseDelayLabel: 'Задержка конца фразы', vadThresholdLabel: 'Порог VAD', vadMinSpeechLabel: 'Минимальная речь', vadMaxPhraseLabel: 'Максимальная фраза', wakeFeedLabel: 'Интервал отправки',
        msUnit: 'мс', secUnit: 'с', phraseDelayHint: 'Сколько тишины ждать после речи, прежде чем завершить фразу и передать её распознавателю.',
        hintKeyword: 'Слово или короткая фраза, после которой режим «Слушать» начинает записывать команду. По умолчанию — «Дипсик».',
        hintAliases: 'Другие варианты произношения ключевого слова через запятую. Они помогают распознать слово, даже если модель услышала его немного иначе.',
        hintVolume: 'Громкость озвучки ответов Voice Live: 0% — без звука, 100% — полная громкость. Не меняет громкость других приложений.',
        hintRate: 'Скорость воспроизведения готовой озвучки: 0.5× — вдвое медленнее, 2× — вдвое быстрее обычной. Голос при синтезе не изменяется.',
        hintSttEngine: 'Локальная модель, которая слушает твой голос. Whisper RU-EN точнее сохраняет английские термины латиницей, но думает около 4–5 секунд. GigaAM v4 почти мгновенный и лучше подходит для быстрых русских команд.',
        hintVoice: 'Голос, которым Voice Live озвучивает ответы. Дмитрий и Денис — локальные русские голоса, синтез идёт на твоём компьютере.',
        hintMicrophone: 'Устройство, с которого записываются голосовые команды и постоянное прослушивание. «По умолчанию» использует микрофон, выбранный в Windows.',
        hintPhraseDelay: 'Задержка перед завершением фразы: сколько миллисекунд тишины Silero VAD ждёт после речи, прежде чем передать фразу распознавателю. Больше — меньше обрезает слова и паузы, но команда отправляется позже.',
        hintVadThreshold: 'Порог уверенности Silero VAD: насколько звук должен быть похож на речь, чтобы считаться речью. Меньше — чувствительнее к тихому голосу и шуму, больше — меньше ложных срабатываний.',
        hintVadMinSpeech: 'Минимальная длительность речи, чтобы Silero VAD признал фрагмент речью. Короткие щелчки и шум короче этого времени игнорируются.',
        hintVadMaxPhrase: 'Максимальная длительность одного речевого фрагмента в секундах. Если говорить без паузы дольше, Silero VAD принудительно завершит фрагмент и отправит его распознавателю.',
        hintWakeFeed: 'Как часто звук микрофона отправляется в локальный детектор ключевого слова. Меньше — быстрее реакция и больше нагрузки; больше — экономнее, но с задержкой.',
        whisperReady: 'Распознавание речи готово', retry: 'Повторить', resume: 'Продолжить', cancel: 'Отменить',
        micDenied: 'Доступ к микрофону запрещён. Разрешите его в Windows и DSH, затем повторите.',
        noMic: 'Микрофон не найден.',
        tooShort: 'Слишком короткая запись. Удерживайте кнопку подольше.',
        micError: 'Не удалось получить звук с микрофона: {message}',
        disconnected: 'Voice Live недоступен. Проверьте, что плагин включён.',
        commandFailed: 'Не удалось отправить команду.', sttStopped: 'Модель распознавания речи не готова.',
        ttsMissing: 'Сначала включите локальный голос Voice Live (этап 1).',
        empty: 'Речь не распознана. Попробуйте ещё раз.',
        'err.no-speech': 'Речь не распознана. Попробуйте ещё раз ближе к микрофону.',
        'err.stt-unavailable': 'Модель распознавания речи ещё готовится.',
        'err.tts-failed': 'Не удалось озвучить ответ. Текст ответа остаётся в диалоге.',
        'err.turn-aborted': 'Ход агента был прерван.',
        'err.turn-interrupted': 'Ход агента был прерван.',
        'err.turn-error': 'Ход агента завершился ошибкой. Подробности — в диалоге.',
        'err.empty-response': 'Агент завершил ход без текстового ответа.',
        'err.wake-no-command': 'После ключевого слова команда не распознана. Нажмите «Слушать» и повторите фразу.',
        'err.prompt-failed': 'Не удалось отправить команду в текущую сессию.',
        'err.text-too-long': 'Команда слишком длинная.',
        'err.default': 'Не удалось выполнить голосовую команду.',
      },
      en: {
        talk: 'Talk', stop: 'Stop', recording: 'Recording…', uploading: 'Transcribing speech…',
        transcribing: 'Transcribing…', thinking: 'Thinking…', working: 'Working…', synthesizing: 'Preparing spoken reply…', speaking: 'Speaking the reply…',
        sent: 'Command: “{text}”', stopVoice: 'Stop audio', preparing: 'Speech-recognition model: {percent}%', loading: 'Loading the speech-recognition model…',
        wakePreparing: 'Wake detector: {percent}%', wakeLoading: 'Loading wake detector…', wakeRetry: 'Retry detector',
        vadPreparing: 'Silero VAD: {percent}%', vadLoading: 'Preparing Silero VAD…', vadRetry: 'Retry VAD',
        listenWake: 'Listen for “{word}”', listenHere: 'Listen here', listenHereFull: 'Listen for “{word}” in this tab', stopWake: 'Stop listening', listeningWake: 'Listening for “{word}”…', wakeCommand: 'Listening for the command…', wakeHeard: 'Heard “{keyword}”', wakeRest: 'Phrase remainder: “{text}”',
        wakeBoundElsewhere: 'Voice is linked to another tab', wakeBoundHere: 'Voice is linked to this tab', wakeStarting: 'Linking voice to this tab…',
        wakeNoMic: 'Could not start listening: {message}',
        settingsOpen: 'Settings', settingsTitle: 'Voice Live settings', settingsSubtitle: 'Voice, speech recognition, microphone and continuous-listening timings.', closePopup: 'Close settings', later: 'Later',
        keywordLabel: 'Wake word', aliasesLabel: 'Comma-separated aliases', saveSettings: 'Save', saving: 'Saving…', savedSettings: 'Settings saved', cancelEdit: 'Cancel',
        volumeLabel: 'Volume', rateLabel: 'Speech rate', micLabel: 'Microphone', defaultMic: 'Default', micOption: 'Microphone {n}',
        voiceLabel: 'Speech voice', voiceDmitri: 'Dmitri', voiceDenis: 'Denis', voiceHint: 'Local Russian voice',
        sttEngineLabel: 'Speech recognition', sttCodeswitch: 'Whisper RU-EN', sttCodeswitchShort: 'Accurate, with English terms',
        sttGigaam: 'GigaAM v4', sttGigaamShort: 'Fast, Russian',
        chooseModelStatus: 'Choose a speech-recognition model',
        onboardingTitle: 'Choose which model will listen to your voice', chooseModelTrigger: 'Choose model',
        onboardingIntro: 'Two local options are available. Nothing is downloaded until you choose. You can switch models later in settings.',
        preferredBadge: 'Recommended for mixed speech', fastBadge: 'Fastest',
        codeswitchSummary: 'Whisper for Russian speech with English technical terms. Keeps GitHub, Python and Chrome in Latin script.',
        codeswitchMeta: 'Speed: about 4–5 s per short command • Download: ~819 MB • Plugin installs its Python environment automatically • Apache-2.0',
        gigaamSummary: 'A compact model for fast Russian commands. It may render English words in Cyrillic: “пайтан” instead of Python.',
        gigaamMeta: 'Speed: nearly instant • Download: ~167 MB • No separate Python needed • MIT',
        installChosenModel: 'Choose and install', installingModel: 'Saving choice…', onboardingFootnote: 'The automatic download starts after you choose; progress is shown here. Internet is needed only to prepare the model.',
        modelSaved: 'Choice saved. Preparing the selected model…',
        sttEngineHint: 'Whisper RU-EN is specialised for Russian speech containing English technical terms, but is slower. GigaAM is faster but may write English words in Cyrillic. Switching engines restarts the plugin row; all required files are downloaded and installed automatically.',
        phraseDelayLabel: 'Phrase-end delay', vadThresholdLabel: 'VAD threshold', vadMinSpeechLabel: 'Minimum speech', vadMaxPhraseLabel: 'Maximum phrase', wakeFeedLabel: 'Send interval',
        msUnit: 'ms', secUnit: 's', phraseDelayHint: 'How much silence to wait after speech before ending the phrase and sending it to the recogniser.',
        hintKeyword: 'The word or short phrase that starts command recording in listening mode. The default is “Дипсик”.',
        hintAliases: 'Other comma-separated pronunciations of the wake word. They help recognition when the model hears the word slightly differently.',
        hintVolume: 'Playback volume for Voice Live replies: 0% is silent and 100% is full volume. It does not change other applications.',
        hintRate: 'Playback speed of the synthesised reply: 0.5× is half speed and 2× is double speed. The synthesised voice itself is unchanged.',
        hintSttEngine: 'The local model that listens to your voice. Whisper RU-EN preserves English technical terms in Latin script more accurately but takes about 4–5 seconds. GigaAM v4 is nearly instant and better suited to fast Russian commands.',
        hintVoice: 'The voice used to read Voice Live replies aloud. Dmitri and Denis are local Russian voices synthesised on your computer.',
        hintMicrophone: 'The device used for voice commands and continuous listening. “Default” uses the microphone selected in Windows.',
        hintPhraseDelay: 'Phrase-end delay: how many milliseconds of silence Silero VAD waits after speech before sending the phrase to recognition. Larger values cut words and pauses less often but delay sending the command.',
        hintVadThreshold: 'Silero VAD confidence threshold: how much a sound must resemble speech to count as speech. Lower is more sensitive to quiet voices and noise; higher reduces false triggers.',
        hintVadMinSpeech: 'Minimum speech duration required for Silero VAD to treat a fragment as speech. Clicks and noise shorter than this are ignored.',
        hintVadMaxPhrase: 'Maximum duration of one speech fragment in seconds. If you speak longer without a pause, Silero VAD forcibly ends and sends the fragment to recognition.',
        hintWakeFeed: 'How often microphone audio is sent to the local wake-word detector. Lower means faster reaction and more load; higher is lighter but less responsive.',
        whisperReady: 'Speech recognition ready', retry: 'Retry', resume: 'Resume', cancel: 'Cancel',
        micDenied: 'Microphone access is denied. Allow it in Windows and DSH, then try again.',
        noMic: 'No microphone was found.',
        tooShort: 'Recording is too short. Hold the button a little longer.',
        micError: 'Could not capture microphone audio: {message}',
        disconnected: 'Voice Live is unavailable. Check that the plugin is enabled.',
        commandFailed: 'Could not send the command.', sttStopped: 'The speech-recognition model is not ready.',
        ttsMissing: 'Enable the Voice Live local speech bundle (stage 1) first.',
        empty: 'Speech was not recognized. Try again.',
        'err.no-speech': 'Speech was not recognized. Try again closer to the microphone.',
        'err.stt-unavailable': 'The speech-recognition model is still being prepared.',
        'err.tts-failed': 'Could not speak the reply. Its text remains in the conversation.',
        'err.turn-aborted': 'The agent turn was aborted.',
        'err.turn-interrupted': 'The agent turn was interrupted.',
        'err.turn-error': 'The agent turn ended with an error. Details are in the conversation.',
        'err.empty-response': 'The agent finished without a text reply.',
        'err.wake-no-command': 'No command was recognized after the wake word. Press Listen and repeat the phrase.',
        'err.prompt-failed': 'Could not send the command to the current Session.',
        'err.text-too-long': 'The command is too long.',
        'err.default': 'Could not complete the voice command.',
      },
    }
    const T = {
      root: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 8px', minWidth: 0, color: 'var(--dsw-alias-label-secondary)', fontSize: 'calc(var(--dsh-content-font-size-secondary, 13px) - 1px)', lineHeight: 'calc(20px + var(--dsh-content-font-delta-secondary, 0px))' },
      dot: color => ({ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: color, flex: 'none', display: 'inline-block' }),
      button: disabled => ({ border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: '6px', padding: '1px 9px', background: 'transparent', color: 'var(--dsw-alias-label-primary)', font: 'inherit', lineHeight: 'inherit', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1 }),
      text: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' },
      error: { color: 'var(--dsw-alias-state-error-primary)' },
      track: { width: '76px', height: '4px', borderRadius: '999px', overflow: 'hidden', backgroundColor: 'var(--dsw-alias-border-l1)', flex: 'none' },
      fill: percent => ({ width: `${Math.max(0, Math.min(100, percent))}%`, height: '100%', backgroundColor: 'var(--dsw-alias-brand-primary)' }),
      form: { display: 'flex', flexDirection: 'column', width: '100%', flex: '1 1 auto', minHeight: 0, overflow: 'hidden' },
      formBody: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', alignContent: 'flex-start', gap: '14px 20px', width: '100%', boxSizing: 'border-box', padding: '22px 26px 26px', overflowY: 'auto', overflowX: 'hidden', minHeight: 0 },
      field: { display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 },
      input: { border: '1px solid var(--dsw-alias-border-l2)', borderRadius: '7px', padding: '4px 8px', background: 'transparent', color: 'var(--dsw-alias-label-primary)', font: 'inherit', lineHeight: '19px', minWidth: '90px', width: '160px' },
      fullField: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', width: '100%' },
      groupLabel: { color: 'var(--dsw-alias-label-secondary)', flex: 'none' },
      labelText: { display: 'inline-flex', alignItems: 'center', gap: '6px' },
      hintMark: {
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '15px', height: '15px', flex: 'none',
        boxSizing: 'border-box', borderRadius: '50%', border: '1px solid var(--dsw-alias-border-l2)',
        color: 'var(--dsw-alias-label-secondary)', fontSize: '10px', lineHeight: '13px', fontWeight: 650, cursor: 'help',
      },
      hintBubble: {
        position: 'fixed', zIndex: 10001, boxSizing: 'border-box', width: 'max-content',
        maxWidth: 'min(320px, calc(100vw - 24px))', padding: '10px 13px', borderRadius: '10px',
        border: '1px solid var(--dsw-alias-border-l2)', backgroundColor: 'var(--dsw-alias-bg-overlay)',
        color: 'var(--dsw-alias-label-primary)', fontSize: '12px', lineHeight: '18px', fontWeight: 400,
        whiteSpace: 'normal', pointerEvents: 'none', boxShadow: '0 10px 28px rgba(0, 0, 0, 0.45)',
      },
      choiceGroup: { display: 'flex', flexWrap: 'wrap', alignItems: 'stretch', gap: '8px', minWidth: 0 },
      choiceCard: (chosen, disabled) => ({
        display: 'inline-flex', alignItems: 'center', gap: '8px', minWidth: 0, padding: '8px 12px', borderRadius: '10px',
        border: `1px solid ${chosen ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l2)'}`,
        backgroundColor: chosen ? 'var(--dsw-alias-bg-layer-2)' : 'transparent', color: 'var(--dsw-alias-label-primary)',
        font: 'inherit', lineHeight: '18px', textAlign: 'left', cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.55 : 1, boxShadow: chosen ? 'inset 0 0 0 1px var(--dsw-alias-brand-primary)' : 'none',
      }),
      radioOuter: chosen => ({
        width: '14px', height: '14px', borderRadius: '50%', flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        border: `1.5px solid ${chosen ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l2)'}`,
        backgroundColor: chosen ? 'var(--dsw-alias-brand-primary)' : 'transparent',
      }),
      radioDot: { width: '6px', height: '6px', borderRadius: '50%', backgroundColor: 'var(--dsw-alias-bg-layer-2)' },
      choiceBody: { display: 'flex', flexDirection: 'column', gap: '1px', minWidth: 0 },
      choiceTitle: { fontWeight: 600 },
      choiceSub: { fontSize: '11px', lineHeight: '15px', color: 'var(--dsw-alias-label-secondary)' },
      backdrop: {
        position: 'fixed', inset: 0, zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center',
        boxSizing: 'border-box', padding: '24px', backgroundColor: 'rgba(0, 0, 0, 0.6)', pointerEvents: 'auto',
      },
      modal: {
        display: 'flex', flexDirection: 'column', width: 'min(820px, calc(100vw - 48px))', maxHeight: 'calc(100vh - 48px)',
        overflow: 'hidden', borderRadius: '16px', border: '1px solid var(--dsw-alias-border-l2)', outline: 'none',
        backgroundColor: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)',
        boxShadow: '0 24px 80px rgba(0, 0, 0, 0.5), 0 4px 16px rgba(0, 0, 0, 0.28)', fontSize: '13px', lineHeight: '20px',
      },
      modalHeader: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '20px', padding: '22px 26px 18px', borderBottom: '1px solid var(--dsw-alias-border-l1)', flex: 'none' },
      modalTitle: { fontSize: '18px', lineHeight: '25px', fontWeight: 650, color: 'var(--dsw-alias-label-primary)' },
      modalSubtitle: { marginTop: '4px', color: 'var(--dsw-alias-label-secondary)', fontSize: '12.5px', lineHeight: '19px' },
      closeButton: {
        width: '34px', height: '34px', flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0,
        border: '1px solid var(--dsw-alias-border-l2)', borderRadius: '10px', background: 'transparent',
        color: 'var(--dsw-alias-label-secondary)', font: 'inherit', lineHeight: 1, cursor: 'pointer', boxSizing: 'border-box',
      },
      closeIcon: { display: 'block', width: '16px', height: '16px', margin: 'auto', pointerEvents: 'none' },
      modalBody: { display: 'flex', flexDirection: 'column', gap: '18px', padding: '22px 26px 26px', overflowY: 'auto', minHeight: 0 },
      modalFooter: {
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px 18px',
        width: '100%', boxSizing: 'border-box', padding: '16px 26px 20px', flex: 'none',
        borderTop: '1px solid var(--dsw-alias-border-l1)', backgroundColor: 'var(--dsw-alias-bg-layer-1)',
      },
      modalActions: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px 18px' },
      onboardingIntro: { color: 'var(--dsw-alias-label-secondary)', lineHeight: '20px' },
      modelGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '12px' },
      modelCard: (chosen, disabled) => ({
        display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: '8px', padding: '12px', borderRadius: '10px',
        border: `1px solid ${chosen ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l2)'}`,
        backgroundColor: 'var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-2))', color: 'var(--dsw-alias-label-primary)',
        font: 'inherit', lineHeight: '18px', textAlign: 'left', cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.55 : 1, boxShadow: chosen ? 'inset 0 0 0 1px var(--dsw-alias-brand-primary)' : 'none',
      }),
      modelHead: { display: 'flex', alignItems: 'center', gap: '8px', width: '100%' },
      modelName: { fontSize: '14px', lineHeight: '20px', fontWeight: 650, flex: 1 },
      badge: chosen => ({
        display: 'inline-flex', alignItems: 'center', padding: '1px 7px', borderRadius: '999px', fontSize: '11px', lineHeight: '17px',
        border: `1px solid ${chosen ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l2)'}`,
        color: chosen ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-label-secondary)', whiteSpace: 'nowrap',
      }),
      modelSummary: { color: 'var(--dsw-alias-label-primary)', lineHeight: '19px' },
      modelMeta: { color: 'var(--dsw-alias-label-secondary)', fontSize: '11.5px', lineHeight: '17px' },
      hints: {
        display: 'flex', flexDirection: 'column', gap: '7px', width: '100%', boxSizing: 'border-box',
        padding: '12px 16px', borderRadius: '10px', border: '1px solid var(--dsw-alias-border-l1)',
        backgroundColor: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-label-secondary)',
        fontSize: '12px', lineHeight: '18px',
      },
      primaryButton: disabled => ({
        alignSelf: 'flex-start', border: '1px solid var(--dsw-alias-brand-primary)', borderRadius: '9px', padding: '8px 16px',
        background: 'var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-layer-2))', color: 'var(--dsw-alias-label-primary)',
        font: 'inherit', lineHeight: '19px', fontWeight: 600, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1,
      }),
      secondaryButton: disabled => ({
        border: '1px solid var(--dsw-alias-border-l2)', borderRadius: '9px', padding: '8px 16px',
        background: 'transparent', color: 'var(--dsw-alias-label-primary)', font: 'inherit', lineHeight: '19px',
        cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1,
      }),
    }
    // The dock stays compact; modal content is published to DSH's frame-wide shell.overlay slot.
    const popupStore = (() => {
      let current = null
      const listeners = new Set()
      return {
        get: () => current,
        set(owner, node) {
          if (!node && current === null) return
          if (current?.owner === owner && current.node === node) return
          current = node ? { owner, node } : null
          for (const listener of listeners) listener(current)
        },
        clear(owner) {
          if (current?.owner !== owner) return
          current = null
          for (const listener of listeners) listener(current)
        },
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
      }
    })()
    function VoiceOverlay() {
      const [entry, setEntry] = React.useState(popupStore.get())
      React.useEffect(() => popupStore.subscribe(setEntry), [])
      return entry?.node ?? null
    }
    function CloseIcon() {
      return h('svg', { style: T.closeIcon, viewBox: '0 0 16 16', 'aria-hidden': true, focusable: 'false' },
        h('path', { d: 'M4 4L12 12M12 4L4 12', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }))
    }
    function tr(t, key, params) {
      const raw = t(key, params)
      if (raw !== key) return raw
      let value = dict.ru[key] ?? key
      for (const [name, replacement] of Object.entries(params ?? {})) value = value.replaceAll(`{${name}}`, String(replacement))
      return value
    }
    function b64(bytes) {
      let binary = ''
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      return btoa(binary)
    }
    function resample(samples, from, to) {
      if (from === to) return samples
      const out = new Float32Array(Math.floor(samples.length * to / from))
      const ratio = from / to
      for (let i = 0; i < out.length; i += 1) {
        const at = i * ratio, j = Math.floor(at), f = at - j
        const a = samples[j] ?? 0, b = samples[j + 1] ?? a
        out[i] = a + (b - a) * f
      }
      return out
    }
    function pcm16Bytes(samples) {
      const buffer = new ArrayBuffer(samples.length * 2)
      const view = new DataView(buffer)
      for (let i = 0; i < samples.length; i += 1) {
        const s = Math.max(-1, Math.min(1, samples[i] || 0))
        view.setInt16(i * 2, Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), true)
      }
      return new Uint8Array(buffer)
    }
    function pcm16Base64(samples) { return b64(pcm16Bytes(samples)) }
    // One microphone can feed only one bound conversation. This controller outlives a tab's
    // React view, so switching conversations keeps the active binding alive in the background.
    const wakeController = (() => {
      let capture = null
      let state = { phase: 'off', sessionId: null, result: null, error: null }
      const listeners = new Set()
      const snapHandlers = new Map()
      const publish = patch => {
        state = { ...state, ...patch }
        for (const listener of [...listeners]) listener(state)
      }
      const subscribe = listener => { listeners.add(listener); return () => listeners.delete(listener) }
      const get = () => state
      const registerSnap = (sessionId, handler) => {
        snapHandlers.set(sessionId, handler)
        return () => { if (snapHandlers.get(sessionId) === handler) snapHandlers.delete(sessionId) }
      }
      const post = async (path, payload, token) => {
        const response = await fetch(`${BASE}/${path}`, {
          method: 'POST', credentials: 'same-origin', cache: 'no-store',
          headers: { 'content-type': 'application/json', 'x-voice-live-token': token }, body: JSON.stringify(payload ?? {}),
        })
        let answer = null
        try { answer = await response.json() } catch { /* empty error */ }
        if (!response.ok) throw new Error(answer?.error?.message ?? `HTTP ${response.status}`)
        return answer
      }
      const release = async current => {
        current.processor.onaudioprocess = null
        try { current.source.disconnect(); current.processor.disconnect(); current.gain.disconnect() } catch { /* already disconnected */ }
        for (const track of current.stream.getTracks()) track.stop()
        try { await current.context.close() } catch { /* closed */ }
      }
      const stop = async ({ disarm = true } = {}) => {
        const current = capture
        capture = null
        if (current) await release(current)
        if (state.phase !== 'off' || state.sessionId !== null || state.result !== null || state.error !== null) {
          publish({ phase: 'off', sessionId: null, result: null, error: null })
        }
        if (current && disarm) { try { await post('wake-disarm', { sessionId: current.sessionId }, current.token) } catch { /* already disarmed */ } }
      }
      const start = async ({ sessionId, token, feedMs, microphoneId, initialRevision, translate }) => {
        if (capture) await stop({ disarm: false })
        publish({ phase: 'starting', sessionId, result: null, error: null })
        let stream, context, armed = false
        try {
          if (!token) throw new Error(translate('commandFailed'))
          if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no mediaDevices'), { voiceMessage: translate('noMic') })
          await post('wake-arm', { sessionId }, token)
          armed = true
          stream = await navigator.mediaDevices.getUserMedia(microphoneId ? { audio: { deviceId: { exact: microphoneId } } } : { audio: true })
          const AudioCtor = window.AudioContext || window.webkitAudioContext
          context = new AudioCtor()
          if (context.state === 'suspended') await context.resume()
          const source = context.createMediaStreamSource(stream)
          const processor = context.createScriptProcessor(4096, 1, 1)
          const gain = context.createGain(); gain.gain.value = 0
          const interval = Math.max(50, Math.min(500, Number(feedMs ?? 100)))
          const current = {
            stream, context, source, processor, gain, queue: [], sending: false,
            minBytes: Math.round(16000 * interval / 1000) * 2, sessionId, token, revision: initialRevision ?? null,
          }
          // Continuous listening must not depend on hidden-page timers. Audio callbacks drive
          // the uplink; replies from Host carry a state revision that triggers an immediate refresh.
          const flushWake = async () => {
            if (capture !== current || current.sending || current.queue.length === 0) return
            if (current.queue.reduce((sum, part) => sum + part.length, 0) < current.minBytes) return
            current.sending = true
            const total = current.queue.reduce((sum, part) => sum + part.length, 0)
            const bytes = new Uint8Array(total); let offset = 0
            for (const part of current.queue) { bytes.set(part, offset); offset += part.length }
            current.queue = []
            try {
              const r = await fetch(`${BASE}/wake-feed?sessionId=${encodeURIComponent(sessionId)}`, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'x-voice-live-token': token, 'content-type': 'application/octet-stream' }, body: bytes })
              const answer = await r.json()
              if (!r.ok) throw new Error(answer.error?.message ?? `HTTP ${r.status}`)
              if (capture !== current) return
              if (answer.armed === false && answer.completed === undefined) {
                // Pending interactions, a lease expiry or another window's explicit rebind detached this capture.
                await stop({ disarm: false })
                return
              }
              if (answer.detected) publish({ result: { keyword: answer.detected, remainder: answer.remainder ?? '' } })
              else if (!answer.completed && typeof answer.remainder === 'string' && state.result && state.result.remainder !== answer.remainder) publish({ result: { ...state.result, remainder: answer.remainder } })
              if (answer.completed) publish({ result: null })
              const changed = typeof answer.revision === 'number' && answer.revision !== current.revision
              if ((answer.completed || changed) && capture === current) {
                try {
                  const latestResponse = await fetch(`${BASE}/status`, { credentials: 'same-origin', cache: 'no-store' })
                  if (!latestResponse.ok) throw new Error(`HTTP ${latestResponse.status}`)
                  const latest = await latestResponse.json()
                  if (capture === current) {
                    current.revision = latest.revision ?? null
                    snapHandlers.get(sessionId)?.(latest)
                  }
                } catch { /* Keep listening after a transient status refresh failure; the next audio response retries. */ }
              }
            } catch (error) {
              if (capture === current) {
                await stop({ disarm: true })
                publish({ phase: 'off', sessionId: current.sessionId, result: null, error: translate('wakeNoMic', { message: error.message }) })
              }
            } finally {
              current.sending = false
              if (capture === current && current.queue.reduce((sum, part) => sum + part.length, 0) >= current.minBytes) void flushWake()
            }
          }
          processor.onaudioprocess = event => {
            if (capture !== current) return
            const chunk = resample(new Float32Array(event.inputBuffer.getChannelData(0)), context.sampleRate, 16000)
            current.queue.push(pcm16Bytes(chunk))
            void flushWake()
          }
          source.connect(processor); processor.connect(gain); gain.connect(context.destination)
          capture = current
          publish({ phase: 'listening', sessionId, result: null, error: null })
        } catch (error) {
          for (const track of stream?.getTracks?.() ?? []) track.stop()
          try { await context?.close() } catch { /* closed */ }
          if (armed) { try { await post('wake-disarm', { sessionId }, token) } catch { /* not armed */ } }
          publish({ phase: 'off', sessionId, result: null, error: error?.voiceMessage ?? translate('wakeNoMic', { message: error?.message ?? String(error) }) })
        }
      }
      return { get, subscribe, registerSnap, start, stop }
    })()
    function VoiceControl(props) {
      const { t, sessionId } = props
      const [snap, setSnap] = React.useState({ data: null, offline: false })
      const [local, setLocal] = React.useState('idle')
      const [wakeState, setWakeState] = React.useState(() => wakeController.get())
      const [editOpen, setEditOpen] = React.useState(false)
      const [onboardingDismissed, setOnboardingDismissed] = React.useState(false)
      const [hint, setHint] = React.useState(null)
      const [draftKeyword, setDraftKeyword] = React.useState('')
      const [draftAliases, setDraftAliases] = React.useState('')
      const [draftVolume, setDraftVolume] = React.useState('1')
      const [draftRate, setDraftRate] = React.useState('1')
      const [draftMic, setDraftMic] = React.useState('')
      const [draftVoice, setDraftVoice] = React.useState('dmitri')
      const [draftSttEngine, setDraftSttEngine] = React.useState('')
      const [draftPhraseDelay, setDraftPhraseDelay] = React.useState('500')
      const [draftVadThreshold, setDraftVadThreshold] = React.useState('0.5')
      const [draftMinSpeech, setDraftMinSpeech] = React.useState('250')
      const [draftMaxPhrase, setDraftMaxPhrase] = React.useState('30')
      const [draftFeedMs, setDraftFeedMs] = React.useState('100')
      const [micDevices, setMicDevices] = React.useState([])
      const [saveBusy, setSaveBusy] = React.useState(false)
      const [saveNotice, setSaveNotice] = React.useState(null)
      const [localError, setLocalError] = React.useState(null)
      const [busy, setBusy] = React.useState(false)
      const sessionRef = React.useRef(sessionId)
      sessionRef.current = sessionId
      const captureRef = React.useRef(null)
      const audioRef = React.useRef(null)
      const audioUrlRef = React.useRef(null)
      const playedRef = React.useRef(null)
      const popupOwner = React.useRef({}).current
      const hintReadyRef = React.useRef(false)
      const statusRevisionRef = React.useRef(null)
      const localRef = React.useRef('idle')
      localRef.current = local
      React.useEffect(() => wakeController.subscribe(setWakeState), [])
      React.useEffect(() => wakeController.registerSnap(sessionId, latest => setSnap({ data: latest, offline: false })), [sessionId])

      React.useEffect(() => {
        let alive = true, timer
        const poll = async () => {
          try {
            const r = await fetch(`${BASE}/status`, { credentials: 'same-origin', cache: 'no-store' })
            if (!r.ok) throw new Error(`HTTP ${r.status}`)
            const data = await r.json()
            if (!alive) return
            statusRevisionRef.current = data.revision ?? null
            setSnap({ data, offline: false })
            const active = data.phase !== 'idle' || data.stt?.phase !== 'ready' || !data.tts?.available || data.wake?.armed === true
            timer = setTimeout(poll, active ? 350 : 1500)
          } catch (_error) {
            if (!alive) return
            setSnap(previous => ({ data: previous.data, offline: true }))
            timer = setTimeout(poll, 1500)
          }
        }
        void poll()
        return () => { alive = false; clearTimeout(timer) }
      }, [])

      const data = snap.data
      const status = data && data.sessionId === sessionId ? data : null
      const token = data?.controlToken
      const send = React.useCallback(async (path, payload) => {
        if (!token) throw new Error('no control token')
        const r = await fetch(`${BASE}/${path}`, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json', 'x-voice-live-token': token }, body: JSON.stringify(payload ?? {}) })
        let body = null
        try { body = await r.json() } catch { /* empty error */ }
        if (!r.ok) throw new Error(body?.error?.message ?? `HTTP ${r.status}`)
        return body
      }, [token])

      const stopLocalAudio = React.useCallback(() => {
        const audio = audioRef.current
        if (audio) { audio.onended = null; audio.onerror = null; audio.pause(); audioRef.current = null }
        if (audioUrlRef.current) { URL.revokeObjectURL(audioUrlRef.current); audioUrlRef.current = null }
      }, [])

      React.useEffect(() => {
        const current = audioRef.current
        if (status?.phase === 'speaking' && status.audio?.id) {
          if (playedRef.current === status.audio.id || localRef.current !== 'idle') return
          playedRef.current = status.audio.id
          void (async () => {
            try {
              const r = await fetch(`${BASE}/audio?id=${encodeURIComponent(status.audio.id)}`, { credentials: 'same-origin', cache: 'no-store', headers: { 'x-voice-live-token': token } })
              if (!r.ok) throw new Error(`audio HTTP ${r.status}`)
              const blob = await r.blob()
              stopLocalAudio()
              const url = URL.createObjectURL(blob)
              audioUrlRef.current = url
              const audio = new Audio(url)
              audio.volume = Math.max(0, Math.min(1, Number(data?.preferences?.volume ?? 1)))
              audio.playbackRate = Math.max(0.5, Math.min(2, Number(data?.preferences?.rate ?? 1)))
              audioRef.current = audio
              audio.onended = () => { stopLocalAudio(); void send('playback-done', { sessionId, audioId: status.audio.id }).catch(() => {}) }
              audio.onerror = () => { stopLocalAudio(); void send('playback-done', { sessionId, audioId: status.audio.id }).catch(() => {}) }
              await audio.play()
            } catch (error) {
              setLocalError(tr(t, 'err.tts-failed'))
              void send('playback-done', { sessionId, audioId: status.audio.id }).catch(() => {})
            }
          })()
        } else if (status?.phase !== 'speaking' && current) {
          stopLocalAudio()
        }
      }, [status?.phase, status?.audio?.id, token, sessionId, send, stopLocalAudio, t, data?.preferences?.volume, data?.preferences?.rate])

      const releaseCapture = React.useCallback(async () => {
        const capture = captureRef.current
        captureRef.current = null
        if (!capture) return null
        capture.processor.onaudioprocess = null
        try { capture.source.disconnect(); capture.processor.disconnect(); capture.gain.disconnect() } catch { /* already disconnected */ }
        for (const track of capture.stream.getTracks()) track.stop()
        try { await capture.context.close() } catch { /* closed */ }
        let total = 0
        for (const chunk of capture.chunks) total += chunk.length
        const merged = new Float32Array(total)
        let offset = 0
        for (const chunk of capture.chunks) { merged.set(chunk, offset); offset += chunk.length }
        return { samples: merged, sampleRate: capture.context.sampleRate }
      }, [])

      React.useEffect(() => () => {
        void releaseCapture()
        stopLocalAudio()
        const capture = captureRef.current
        if (capture) for (const track of capture.stream.getTracks()) track.stop()
      }, [releaseCapture, stopLocalAudio])

      const startRecording = async () => {
        setLocalError(null)
        if (!data?.stt || data.stt.phase !== 'ready' || !data.tts?.available) return
        if (!navigator.mediaDevices?.getUserMedia) { setLocalError(tr(t, 'noMic')); return }
        let stream, context
        try {
          const audioConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
          stream = await navigator.mediaDevices.getUserMedia({ audio: data?.preferences?.microphoneId ? { ...audioConstraints, deviceId: { exact: data.preferences.microphoneId } } : audioConstraints })
          const AudioCtor = window.AudioContext || window.webkitAudioContext
          context = new AudioCtor()
          if (context.state === 'suspended') await context.resume()
          const source = context.createMediaStreamSource(stream)
          const processor = context.createScriptProcessor(4096, 1, 1)
          const gain = context.createGain(); gain.gain.value = 0
          const chunks = []
          processor.onaudioprocess = event => { chunks.push(new Float32Array(event.inputBuffer.getChannelData(0))) }
          source.connect(processor); processor.connect(gain); gain.connect(context.destination)
          captureRef.current = { stream, context, source, processor, gain, chunks }
          if (status?.phase === 'speaking' || status?.phase === 'synthesizing') await send('interrupt', { sessionId }).catch(() => {})
          setLocal('recording')
        } catch (error) {
          for (const track of stream?.getTracks?.() ?? []) track.stop()
          try { await context?.close() } catch { /* closed */ }
          const name = error?.name
          setLocalError(name === 'NotAllowedError' || name === 'SecurityError' ? tr(t, 'micDenied') : name === 'NotFoundError' || name === 'DevicesNotFoundError' ? tr(t, 'noMic') : tr(t, 'micError', { message: error?.message ?? String(error) }))
        }
      }

      const stopAndSend = async () => {
        setLocal('uploading')
        const captured = await releaseCapture()
        if (!captured || captured.samples.length < captured.sampleRate * 0.2) {
          setLocal('idle'); setLocalError(tr(t, 'tooShort')); return
        }
        const samples = resample(captured.samples, captured.sampleRate, 16000)
        try {
          await send('transcribe', { sessionId, audio: pcm16Base64(samples) })
        } catch (error) {
          setLocalError(error.message || tr(t, 'commandFailed'))
        } finally { setLocal('idle') }
      }

      const interrupt = async () => {
        setBusy(true)
        try { stopLocalAudio(); await send('interrupt', { sessionId }) } catch (error) { setLocalError(tr(t, 'commandFailed')) } finally { setBusy(false) }
      }
      const stopWake = async (disarm = true) => { await wakeController.stop({ disarm }) }
      const startWake = async () => {
        setLocalError(null)
        if (!ready || local !== 'idle') return
        if (status?.phase === 'speaking' || status?.phase === 'synthesizing') {
          stopLocalAudio()
          await send('interrupt', { sessionId }).catch(() => {})
        }
        await wakeController.start({
          sessionId, token, feedMs: data?.preferences?.wakeFeedMs, microphoneId: data?.preferences?.microphoneId,
          initialRevision: statusRevisionRef.current, translate: (key, params) => tr(t, key, params),
        })
      }
      const openSettings = async () => {
        setDraftKeyword(data?.wake?.keyword ?? 'Дипсик')
        setDraftAliases((data?.wake?.aliases ?? []).join(', '))
        setDraftVolume(String(data?.preferences?.volume ?? 1))
        setDraftRate(String(data?.preferences?.rate ?? 1))
        setDraftMic(data?.preferences?.microphoneId ?? '')
        setDraftVoice(data?.tts?.voice ?? data?.preferences?.ttsVoice ?? 'dmitri')
        setDraftSttEngine(data?.preferences?.sttEngine ?? data?.stt?.engine ?? '')
        setDraftPhraseDelay(String(data?.preferences?.phraseEndDelayMs ?? 500))
        setDraftVadThreshold(String(data?.preferences?.vadThreshold ?? 0.5))
        setDraftMinSpeech(String(data?.preferences?.vadMinSpeechMs ?? 250))
        setDraftMaxPhrase(String(data?.preferences?.vadMaxPhraseSec ?? 30))
        setDraftFeedMs(String(data?.preferences?.wakeFeedMs ?? 100))
        setSaveNotice(null)
        setEditOpen(true)
        try {
          const devices = await navigator.mediaDevices?.enumerateDevices?.()
          setMicDevices((devices ?? []).filter(device => device.kind === 'audioinput'))
        } catch { setMicDevices([]) }
      }
      const saveSettings = async event => {
        event.preventDefault()
        setSaveBusy(true); setSaveNotice(null)
        try {
          await send('settings', {
            keyword: draftKeyword, aliases: draftAliases.split(',').map(alias => alias.trim()).filter(Boolean),
            volume: Number(draftVolume), rate: Number(draftRate), microphoneId: draftMic,
            ttsVoice: draftVoice, sttEngine: draftSttEngine, phraseEndDelayMs: Number(draftPhraseDelay), vadThreshold: Number(draftVadThreshold),
            vadMinSpeechMs: Number(draftMinSpeech), vadMaxPhraseSec: Number(draftMaxPhrase), wakeFeedMs: Number(draftFeedMs),
          })
          setEditOpen(false); setSaveNotice({ ok: true, text: tr(t, 'savedSettings') })
        } catch (error) {
          // A normal config change may hot-restart only this bundle row, closing the response connection after the write committed.
          let committed = false
          for (let attempt = 0; attempt < 8 && !committed; attempt += 1) {
            if (attempt > 0) await new Promise(resolve => setTimeout(resolve, 180))
            try {
              const check = await fetch(`${BASE}/status`, { credentials: 'same-origin', cache: 'no-store' })
              const latest = await check.json()
              committed = check.ok && latest.wake?.keyword === draftKeyword.trim() && latest.preferences?.sttEngine === draftSttEngine
              if (committed) setSnap({ data: latest, offline: false })
            } catch { /* the bundle row may still be reconnecting */ }
          }
          if (committed) { setEditOpen(false); setSaveNotice({ ok: true, text: tr(t, 'savedSettings') }) }
          else setSaveNotice({ ok: false, text: error?.message || tr(t, 'commandFailed') })
        } finally { setSaveBusy(false) }
      }
      const installChosenModel = async () => {
        const engine = draftSttEngine
        if (!['codeswitch', 'gigaam'].includes(engine) || saveBusy) return
        setSaveBusy(true); setSaveNotice(null)
        const preferences = data?.preferences ?? {}
        const wake = data?.wake ?? {}
        const payload = {
          keyword: wake.keyword ?? 'Дипсик', aliases: Array.isArray(wake.aliases) ? wake.aliases : ['дипсик'],
          volume: preferences.volume ?? 1, rate: preferences.rate ?? 1, microphoneId: preferences.microphoneId ?? '',
          ttsVoice: data?.tts?.voice ?? preferences.ttsVoice ?? 'dmitri', sttEngine: engine,
          phraseEndDelayMs: preferences.phraseEndDelayMs ?? 500, vadThreshold: preferences.vadThreshold ?? 0.5,
          vadMinSpeechMs: preferences.vadMinSpeechMs ?? 250, vadMaxPhraseSec: preferences.vadMaxPhraseSec ?? 30,
          wakeFeedMs: preferences.wakeFeedMs ?? 100,
        }
        let installed = false
        try {
          await send('settings', payload)
          installed = true
        } catch (error) {
          // The saved config hot-restarts the plugin row; wait until the new status confirms the choice.
          for (let attempt = 0; attempt < 24 && !installed; attempt += 1) {
            if (attempt > 0) await new Promise(resolve => setTimeout(resolve, 250))
            try {
              const check = await fetch(`${BASE}/status`, { credentials: 'same-origin', cache: 'no-store' })
              const latest = await check.json()
              if (check.ok && latest.preferences?.sttEngine === engine && latest.stt?.engine === engine) {
                installed = true
                setSnap({ data: latest, offline: false })
              }
            } catch { /* plugin row is restarting */ }
          }
          if (!installed) setSaveNotice({ ok: false, text: error?.message || tr(t, 'commandFailed') })
        } finally { setSaveBusy(false) }
        if (installed) setSaveNotice({ ok: true, text: tr(t, 'modelSaved') })
      }
      const stt = data?.stt
      const ttsMissing = data && !data.tts?.available
      const ready = stt?.phase === 'ready' && !ttsMissing && !snap.offline
      const wakeWord = data?.wake?.keyword ?? 'Дипсик'
      const wakeReady = data?.wake?.phase === 'ready' && data?.vad?.phase === 'ready' && !snap.offline
      const wakeOwnerId = data?.wake?.armed === true && typeof data.wake.sessionId === 'string' && data.wake.sessionId ? data.wake.sessionId : null
      const wakeBoundHere = wakeOwnerId === sessionId
      const wakeBoundElsewhere = wakeOwnerId !== null && !wakeBoundHere
      const wakeRuntimeHere = wakeState.sessionId === sessionId && wakeState.phase !== 'off'
      const wakeLocal = wakeRuntimeHere ? wakeState.phase : 'off'
      const wakeStarting = wakeLocal === 'starting'
      const wakeResult = wakeRuntimeHere ? wakeState.result : null
      const wakeError = wakeState.sessionId === sessionId ? wakeState.error : null
      const heard = wakeBoundHere ? wakeResult ?? data?.wake?.detected ?? null : null
      const wakeActive = wakeRuntimeHere || wakeBoundHere
      React.useEffect(() => {
        if (wakeRuntimeHere && wakeLocal === 'listening' && data?.interaction) void stopWake(true)
      }, [wakeRuntimeHere, wakeLocal, data?.interaction])
      let stateText = ''
      let tone = 'var(--dsw-alias-brand-primary)'
      if (local === 'recording') { stateText = tr(t, 'recording'); tone = 'var(--dsw-alias-state-error-primary)' }
      else if (local === 'uploading') stateText = tr(t, 'uploading')
      else if (status?.phase === 'transcribing') stateText = tr(t, 'transcribing')
      else if (status?.phase === 'thinking') stateText = tr(t, 'sent', { text: status.transcript }) + ' · ' + tr(t, 'thinking')
      else if (status?.phase === 'working') stateText = tr(t, 'sent', { text: status.transcript }) + ' · ' + tr(t, 'working')
      else if (status?.phase === 'synthesizing') stateText = tr(t, 'synthesizing')
      else if (status?.phase === 'speaking') { stateText = tr(t, 'speaking'); tone = 'var(--dsw-alias-state-success-primary)' }
      else if (status?.phase === 'error') { stateText = tr(t, `err.${status.error?.code}`); if (stateText === `err.${status.error?.code}`) stateText = status.error?.message || tr(t, 'err.default'); tone = 'var(--dsw-alias-state-error-primary)' }
      else if (wakeBoundElsewhere) { stateText = tr(t, 'wakeBoundElsewhere'); tone = 'var(--dsw-alias-label-secondary)' }
      else if (wakeStarting) { stateText = tr(t, 'wakeStarting'); tone = 'var(--dsw-alias-brand-primary)' }
      else if (wakeLocal === 'listening') {
        stateText = wakeResult ? `${tr(t, 'wakeHeard', { keyword: wakeResult.keyword })} · ${tr(t, 'wakeCommand')}` : tr(t, 'listeningWake', { word: wakeWord })
        tone = 'var(--dsw-alias-state-success-primary)'
      }
      else if (wakeBoundHere) { stateText = tr(t, 'wakeBoundHere'); tone = 'var(--dsw-alias-state-success-primary)' }
      else if (heard) { stateText = tr(t, 'wakeHeard', { keyword: heard.keyword }) + (heard.remainder ? ' · ' + tr(t, 'wakeRest', { text: heard.remainder }) : ''); tone = 'var(--dsw-alias-state-success-primary)' }
      else if (stt?.phase === 'unconfigured') { stateText = tr(t, 'chooseModelStatus'); tone = 'var(--dsw-alias-brand-primary)' }
      else if (stt && stt.phase !== 'ready') {
        stateText = stt.phase === 'downloading' ? tr(t, 'preparing', { percent: Math.floor(stt.percent ?? 0) }) : stt.phase === 'failed' ? tr(t, `err.${stt.error?.code}`) : tr(t, 'loading')
        if (stateText === `err.${stt.error?.code}`) stateText = stt.error?.message || tr(t, 'err.default')
        if (stt.phase === 'failed' || stt.phase === 'cancelled') tone = 'var(--dsw-alias-state-error-primary)'
      } else if (ttsMissing) stateText = tr(t, 'ttsMissing')
      else if (data?.wake && data.wake.phase !== 'ready' && !stateText) {
        if (data.wake.phase === 'downloading') stateText = tr(t, 'wakePreparing', { percent: Math.floor(data.wake.percent ?? 0) })
        else if (['checking', 'extracting', 'loading'].includes(data.wake.phase)) stateText = tr(t, 'wakeLoading')
        else if (data.wake.phase === 'failed' || data.wake.phase === 'cancelled') { stateText = data.wake.error?.message || tr(t, 'err.default'); tone = 'var(--dsw-alias-state-error-primary)' }
      }
      else if (data?.vad && data.vad.phase !== 'ready' && !stateText) {
        if (data.vad.phase === 'downloading') stateText = tr(t, 'vadPreparing', { percent: Math.floor(data.vad.percent ?? 0) })
        else if (data.vad.phase === 'checking') stateText = tr(t, 'vadLoading')
        else if (data.vad.phase === 'failed' || data.vad.phase === 'cancelled') { stateText = data.vad.error?.message || tr(t, 'err.default'); tone = 'var(--dsw-alias-state-error-primary)' }
      }

      const micChoices = micDevices.filter(device => device.deviceId).map((device, index) => ({ id: device.deviceId, label: device.label || tr(t, 'micOption', { n: index + 1 }) }))
      if (draftMic && !micChoices.some(choice => choice.id === draftMic)) micChoices.push({ id: draftMic, label: draftMic.slice(-12) })
      const radioMark = chosen => h('span', { style: T.radioOuter(chosen), 'aria-hidden': true }, chosen ? h('span', { style: T.radioDot }) : null)
      const choiceButton = ({ key, chosen, disabled, onClick, label, sub, ariaLabel }) => h('button', {
        key, type: 'button', role: 'radio', 'aria-checked': chosen, 'aria-label': ariaLabel ?? label,
        disabled, style: T.choiceCard(chosen, disabled), onClick,
      }, radioMark(chosen), h('span', { style: T.choiceBody },
        h('span', { style: T.choiceTitle }, label),
        sub ? h('span', { style: T.choiceSub }, sub) : null))
      const modelChoices = [
        { id: 'codeswitch', name: tr(t, 'sttCodeswitch'), short: tr(t, 'sttCodeswitchShort'), badge: tr(t, 'preferredBadge'), summary: tr(t, 'codeswitchSummary'), meta: tr(t, 'codeswitchMeta') },
        { id: 'gigaam', name: tr(t, 'sttGigaam'), short: tr(t, 'sttGigaamShort'), badge: tr(t, 'fastBadge'), summary: tr(t, 'gigaamSummary'), meta: tr(t, 'gigaamMeta') },
      ]
      const choosingModel = stt?.phase === 'unconfigured'
      const chosenModel = modelChoices.find(choice => choice.id === draftSttEngine)
      const showHint = (text, element) => {
        const rect = element.getBoundingClientRect()
        const half = (Math.min(320, window.innerWidth - 24) / 2)
        setHint({
          text,
          left: Math.max(12 + half, Math.min(window.innerWidth - 12 - half, rect.left + rect.width / 2)),
          top: rect.top > window.innerHeight * 0.55 ? Math.max(12, rect.top - 10) : Math.min(window.innerHeight - 12, rect.bottom + 10),
          above: rect.top > window.innerHeight * 0.55,
        })
      }
      const hintProps = key => {
        const text = tr(t, key)
        return {
          onMouseEnter: event => showHint(text, event.currentTarget),
          onMouseLeave: () => setHint(null),
          onFocus: event => { if (hintReadyRef.current) showHint(text, event.currentTarget) },
          onBlur: event => { if (!event.currentTarget.contains(event.relatedTarget)) setHint(null) },
        }
      }
      const labelWithHint = key => h('span', { style: T.labelText }, tr(t, key), h('span', { style: T.hintMark, 'aria-hidden': true }, '?'))
      const onboardingVisible = choosingModel && !onboardingDismissed
      const settingsVisible = editOpen && !choosingModel
      const modalVisible = onboardingVisible || settingsVisible
      const closeModal = () => {
        if (saveBusy) return
        setHint(null)
        if (choosingModel) { setOnboardingDismissed(true); setSaveNotice(null) }
        else setEditOpen(false)
      }
      let modalNode = null
      if (onboardingVisible) {
        modalNode = h('div', { style: T.backdrop, onMouseDown: event => { if (event.target === event.currentTarget) closeModal() } },
          h('div', { style: T.modal, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'voice-live-onboarding-title', tabIndex: -1 },
            h('div', { style: T.modalHeader },
              h('div', null,
                h('div', { id: 'voice-live-onboarding-title', style: T.modalTitle }, tr(t, 'onboardingTitle')),
                h('div', { style: T.modalSubtitle }, tr(t, 'onboardingIntro'))),
              h('button', { type: 'button', style: T.closeButton, 'aria-label': tr(t, 'later'), title: tr(t, 'later'), disabled: saveBusy, onClick: closeModal }, h(CloseIcon))),
            h('div', { style: T.modalBody },
              h('div', { style: T.modelGrid, role: 'radiogroup', 'aria-label': tr(t, 'onboardingTitle') },
                ...modelChoices.map(choice => {
                  const chosen = draftSttEngine === choice.id
                  return h('button', {
                    key: choice.id, type: 'button', role: 'radio', 'aria-checked': chosen, disabled: saveBusy,
                    style: T.modelCard(chosen, saveBusy), onClick: () => { setDraftSttEngine(choice.id); setSaveNotice(null) },
                  },
                    h('span', { style: T.modelHead }, radioMark(chosen), h('span', { style: T.modelName }, choice.name), h('span', { style: T.badge(chosen) }, choice.badge)),
                    h('span', { style: T.modelSummary }, choice.summary),
                    h('span', { style: T.modelMeta }, choice.meta))
                })),
              saveNotice ? h('div', { role: 'alert', style: { ...T.modelMeta, color: 'var(--dsw-alias-state-error-primary)' } }, saveNotice.text) : null,
              h('div', { style: T.modalActions },
                h('button', {
                  type: 'button', disabled: saveBusy || !chosenModel, style: T.primaryButton(saveBusy || !chosenModel),
                  onClick: () => { void installChosenModel() },
                }, saveBusy ? tr(t, 'installingModel') : tr(t, 'installChosenModel')),
                h('span', { style: { ...T.modelMeta, flex: '1 1 260px' } }, tr(t, 'onboardingFootnote'))))))
      } else if (settingsVisible) {
        modalNode = h('div', { style: T.backdrop, onMouseDown: event => { if (event.target === event.currentTarget) closeModal() } },
          h('div', { style: T.modal, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'voice-live-settings-title', tabIndex: -1 },
            h('div', { style: T.modalHeader },
              h('div', null,
                h('div', { id: 'voice-live-settings-title', style: T.modalTitle }, tr(t, 'settingsTitle')),
                h('div', { style: T.modalSubtitle }, tr(t, 'settingsSubtitle'))),
              h('button', { type: 'button', style: T.closeButton, 'aria-label': tr(t, 'closePopup'), title: tr(t, 'closePopup'), disabled: saveBusy, onClick: closeModal }, h(CloseIcon))),
            h('form', { style: T.form, onSubmit: saveSettings },
              h('div', { style: T.formBody },
              h('label', { style: T.field, ...hintProps('hintKeyword') }, labelWithHint('keywordLabel'),
                h('input', { style: { ...T.input, width: '170px' }, value: draftKeyword, maxLength: 80, required: true, disabled: saveBusy, autoFocus: true, onChange: event => setDraftKeyword(event.target.value) })),
              h('label', { style: T.field, ...hintProps('hintAliases') }, labelWithHint('aliasesLabel'),
                h('input', { style: { ...T.input, width: '320px' }, value: draftAliases, disabled: saveBusy, onChange: event => setDraftAliases(event.target.value) })),
              h('label', { style: T.field, ...hintProps('hintVolume') }, labelWithHint('volumeLabel'),
                h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: draftVolume, disabled: saveBusy, 'aria-label': tr(t, 'volumeLabel'), onChange: event => setDraftVolume(event.target.value) }),
                h('span', null, `${Math.round(Number(draftVolume) * 100)}%`)),
              h('label', { style: T.field, ...hintProps('hintRate') }, labelWithHint('rateLabel'),
                h('input', { type: 'range', min: 0.5, max: 2, step: 0.05, value: draftRate, disabled: saveBusy, 'aria-label': tr(t, 'rateLabel'), onChange: event => setDraftRate(event.target.value) }),
                h('span', null, `×${Number(draftRate).toFixed(2)}`)),
              h('div', { style: T.fullField, ...hintProps('hintSttEngine') },
                h('span', { style: T.groupLabel }, labelWithHint('sttEngineLabel')),
                h('div', { style: T.choiceGroup, role: 'radiogroup', 'aria-label': tr(t, 'sttEngineLabel'), 'aria-describedby': 'voice-live-stt-engine-hint' },
                  ...modelChoices.map(choice => choiceButton({
                    key: choice.id, chosen: draftSttEngine === choice.id, disabled: saveBusy, onClick: () => setDraftSttEngine(choice.id),
                    label: choice.name, sub: choice.short, ariaLabel: `${tr(t, 'sttEngineLabel')}: ${choice.name}`,
                  })))),
              h('div', { style: T.fullField, ...hintProps('hintVoice') },
                h('span', { style: T.groupLabel }, labelWithHint('voiceLabel')),
                h('div', { style: T.choiceGroup, role: 'radiogroup', 'aria-label': tr(t, 'voiceLabel') },
                  ...[{ id: 'dmitri', label: tr(t, 'voiceDmitri') }, { id: 'denis', label: tr(t, 'voiceDenis') }].map(voice => choiceButton({
                    key: voice.id, chosen: draftVoice === voice.id, disabled: saveBusy, onClick: () => setDraftVoice(voice.id),
                    label: voice.label, sub: tr(t, 'voiceHint'), ariaLabel: `${tr(t, 'voiceLabel')}: ${voice.label}`,
                  })))),
              h('div', { style: T.fullField, ...hintProps('hintMicrophone') },
                h('span', { style: T.groupLabel }, labelWithHint('micLabel')),
                h('div', { style: T.choiceGroup, role: 'radiogroup', 'aria-label': tr(t, 'micLabel') },
                  ...[{ id: '', label: tr(t, 'defaultMic') }, ...micChoices].map(choice => choiceButton({
                    key: choice.id || 'default', chosen: draftMic === choice.id, disabled: saveBusy, onClick: () => setDraftMic(choice.id),
                    label: choice.label, sub: null, ariaLabel: `${tr(t, 'micLabel')}: ${choice.label}`,
                  })))),
              h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '12px 22px', width: '100%', paddingTop: '4px', borderTop: '1px solid var(--dsw-alias-border-l1)' } },
                h('label', { style: T.field, ...hintProps('hintPhraseDelay') }, labelWithHint('phraseDelayLabel'),
                  h('input', { type: 'range', min: 200, max: 5000, step: 50, value: draftPhraseDelay, disabled: saveBusy, 'aria-label': tr(t, 'phraseDelayLabel'), 'aria-describedby': 'voice-live-phrase-delay-hint', onChange: event => setDraftPhraseDelay(event.target.value) }),
                  h('span', null, `${draftPhraseDelay} ${tr(t, 'msUnit')}`)),
                h('label', { style: T.field, ...hintProps('hintVadThreshold') }, labelWithHint('vadThresholdLabel'),
                  h('input', { type: 'range', min: 0.05, max: 0.95, step: 0.05, value: draftVadThreshold, disabled: saveBusy, 'aria-label': tr(t, 'vadThresholdLabel'), onChange: event => setDraftVadThreshold(event.target.value) }),
                  h('span', null, Number(draftVadThreshold).toFixed(2))),
                h('label', { style: T.field, ...hintProps('hintVadMinSpeech') }, labelWithHint('vadMinSpeechLabel'),
                  h('input', { type: 'range', min: 50, max: 3000, step: 50, value: draftMinSpeech, disabled: saveBusy, 'aria-label': tr(t, 'vadMinSpeechLabel'), onChange: event => setDraftMinSpeech(event.target.value) }),
                  h('span', null, `${draftMinSpeech} ${tr(t, 'msUnit')}`)),
                h('label', { style: T.field, ...hintProps('hintVadMaxPhrase') }, labelWithHint('vadMaxPhraseLabel'),
                  h('input', { type: 'range', min: 5, max: 120, step: 5, value: draftMaxPhrase, disabled: saveBusy, 'aria-label': tr(t, 'vadMaxPhraseLabel'), onChange: event => setDraftMaxPhrase(event.target.value) }),
                  h('span', null, `${draftMaxPhrase} ${tr(t, 'secUnit')}`)),
                h('label', { style: T.field, ...hintProps('hintWakeFeed') }, labelWithHint('wakeFeedLabel'),
                  h('input', { type: 'range', min: 50, max: 500, step: 25, value: draftFeedMs, disabled: saveBusy, 'aria-label': tr(t, 'wakeFeedLabel'), onChange: event => setDraftFeedMs(event.target.value) }),
                  h('span', null, `${draftFeedMs} ${tr(t, 'msUnit')}`)))),
              h('div', { style: T.hints },
                h('span', { id: 'voice-live-phrase-delay-hint', style: T.modelMeta }, tr(t, 'phraseDelayHint')),
                h('span', { id: 'voice-live-stt-engine-hint', style: T.modelMeta }, tr(t, 'sttEngineHint'))),
              saveNotice && !saveNotice.ok ? h('div', { role: 'alert', style: { ...T.modelMeta, color: 'var(--dsw-alias-state-error-primary)' } }, saveNotice.text) : null),
              h('div', { style: T.modalFooter },
                h('button', { type: 'button', disabled: saveBusy, style: T.secondaryButton(saveBusy), onClick: closeModal }, tr(t, 'cancelEdit')),
                h('button', { type: 'button', disabled: saveBusy, style: { ...T.primaryButton(saveBusy), alignSelf: 'auto' }, onClick: saveSettings }, saveBusy ? tr(t, 'saving') : tr(t, 'saveSettings')))))
      }
      const modalWithHint = hint && modalNode
        ? h(React.Fragment, null, modalNode, h('div', {
          id: 'voice-live-active-hint', role: 'tooltip',
          style: { ...T.hintBubble, left: hint.left, top: hint.top, transform: hint.above ? 'translate(-50%, -100%)' : 'translate(-50%, 0)' },
        }, hint.text))
        : modalNode
      React.useLayoutEffect(() => { popupStore.set(popupOwner, modalWithHint) }, [modalWithHint, popupOwner])
      React.useEffect(() => () => popupStore.clear(popupOwner), [popupOwner])
      React.useEffect(() => {
        hintReadyRef.current = false
        if (!modalVisible) { setHint(null); return undefined }
        const timer = setTimeout(() => { hintReadyRef.current = true }, 400)
        return () => clearTimeout(timer)
      }, [modalVisible])
      React.useEffect(() => {
        if (!modalVisible) return undefined
        const onKey = event => {
          if (event.key !== 'Escape' || saveBusy) return
          setHint(null)
          if (choosingModel) { setOnboardingDismissed(true); setSaveNotice(null) } else setEditOpen(false)
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [modalVisible, saveBusy, choosingModel])
      const wakeDisabled = !ready || !wakeReady || local !== 'idle' || busy || wakeStarting
      return h('div', { style: T.root },
        h('button', {
          type: 'button', disabled: !ready || wakeActive || local === 'uploading' || busy,
          style: { ...T.button(!ready || wakeActive || local === 'uploading' || busy), ...(local === 'recording' ? { borderColor: 'var(--dsw-alias-state-error-primary)' } : {}) },
          onClick: () => { if (local === 'recording') void stopAndSend(); else if (local === 'idle') void startRecording() },
        }, local === 'recording' ? tr(t, 'stop') : tr(t, 'talk')),
        h('button', {
          type: 'button', disabled: wakeDisabled,
          style: { ...T.button(wakeDisabled), ...((wakeLocal === 'listening' || wakeBoundHere) ? { borderColor: 'var(--dsw-alias-state-success-primary)' } : {}) },
          'aria-pressed': wakeActive,
          title: wakeBoundElsewhere ? tr(t, 'listenHereFull', { word: wakeWord }) : undefined,
          onClick: () => {
            if (wakeActive) {
              if (wakeRuntimeHere) void stopWake(true)
              else void send('wake-disarm', { sessionId }).catch(() => {})
            } else void startWake()
          },
        }, wakeStarting ? tr(t, 'wakeStarting') : wakeActive ? tr(t, 'stopWake') : wakeBoundElsewhere ? tr(t, 'listenHere') : tr(t, 'listenWake', { word: wakeWord })),
        choosingModel ? h('button', {
          type: 'button', disabled: saveBusy, 'aria-haspopup': 'dialog', 'aria-expanded': onboardingVisible,
          style: T.button(saveBusy), onClick: () => { setOnboardingDismissed(false); setSaveNotice(null) },
        }, tr(t, 'chooseModelTrigger')) : data?.wake ? h('button', {
          type: 'button', disabled: wakeActive || saveBusy, 'aria-haspopup': 'dialog', 'aria-expanded': editOpen,
          style: T.button(wakeActive || saveBusy),
          onClick: () => { setSaveNotice(null); void openSettings() },
        }, tr(t, 'settingsOpen')) : null,
        !modalVisible && saveNotice ? h('span', { role: saveNotice.ok ? 'status' : 'alert', style: { ...T.text, ...(saveNotice.ok ? {} : T.error) } }, saveNotice.text) : null,
        data?.interaction && data.interaction.sessionId === sessionId ? h('span', {
          role: data.interaction.kind === 'manual-confirmation' ? 'alert' : 'status',
          style: { ...T.text, width: '100%', whiteSpace: 'normal', color: 'var(--dsw-alias-state-warning-primary, var(--dsw-alias-label-primary))' },
        }, data.interaction.text) : null,
        local === 'recording' ? h('span', { style: T.dot('var(--dsw-alias-state-error-primary)'), 'aria-hidden': true }) : null,
        wakeLocal === 'listening' || wakeBoundHere ? h('span', { style: T.dot('var(--dsw-alias-state-success-primary)'), 'aria-hidden': true }) : null,
        stateText ? h('span', { role: 'status', style: { ...T.text, color: tone } }, stateText) : null,
        stt?.phase === 'downloading' ? h('div', { role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(stt.percent ?? 0), style: T.track }, h('div', { style: T.fill(stt.percent ?? 0) })) : null,
        stt && (stt.phase === 'failed' || stt.phase === 'cancelled') ? h('button', {
          type: 'button', style: T.button(false),
          onClick: async () => { setBusy(true); setLocalError(null); try { await send('retry') } catch { setLocalError(tr(t, 'commandFailed')) } finally { setBusy(false) } },
        }, stt.phase === 'cancelled' ? tr(t, 'resume') : tr(t, 'retry')) : null,
        data?.wake && (data.wake.phase === 'failed' || data.wake.phase === 'cancelled') ? h('button', {
          type: 'button', style: T.button(false),
          onClick: async () => { setBusy(true); setLocalError(null); try { await send('wake-retry') } catch { setLocalError(tr(t, 'commandFailed')) } finally { setBusy(false) } },
        }, tr(t, 'wakeRetry')) : null,
        data?.vad && (data.vad.phase === 'failed' || data.vad.phase === 'cancelled') ? h('button', {
          type: 'button', style: T.button(false),
          onClick: async () => { setBusy(true); setLocalError(null); try { await send('vad-retry') } catch { setLocalError(tr(t, 'commandFailed')) } finally { setBusy(false) } },
        }, tr(t, 'vadRetry')) : null,
        status?.phase === 'speaking' ? h('button', { type: 'button', disabled: busy, style: T.button(busy), onClick: () => { void interrupt() } }, tr(t, 'stopVoice')) : null,
        localError || wakeError || snap.offline ? h('span', { role: 'alert', style: { ...T.text, ...T.error } }, localError ?? wakeError ?? tr(t, 'disconnected')) : null)
    }
    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en: dict.en, ru: dict.ru }))
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({ name: 'conversation.composer.dock', id: 'voice-live-control', order: 6, locale: NS }, VoiceControl))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'voice-live-popup', order: 50, locale: NS }, VoiceOverlay))
      },
    }
  },
})
