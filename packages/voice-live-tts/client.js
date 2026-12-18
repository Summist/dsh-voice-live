/* Voice Live local speech: preparation status beside the composer and on the bundle page. */
window.__ModuleLoader__.load({
  id: 'dsh-voice-live-tts',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'voice-live-tts'
    const ROUTE = '/voice-live-tts'
    const BUNDLE = 'dsh-voice-live-tts'

    const en = {
      'brand': 'Voice Live',
      'composer.ready': 'Local voice ready',
      'composer.preparing': '{voice}: {percent}%',
      'composer.checking': 'Voice Live: checking voices…',
      'composer.extracting': 'Voice Live: unpacking {voice}…',
      'composer.loading': 'Voice Live: loading the local engine…',
      'composer.failed': 'Voice not ready',
      'composer.cancelled': 'Download cancelled',
      'composer.disconnected': 'Voice Live host is unavailable',
      'phase.idle': 'Preparing to check local voices…',
      'phase.checking': 'Checking cached voices…',
      'phase.downloading': 'Downloading {voice}…',
      'phase.extracting': 'Unpacking {voice}…',
      'phase.loading': 'Loading the local speech engine…',
      'phase.ready': 'Voices are ready — replies can be read aloud',
      'phase.failed': 'Could not prepare the local voice',
      'phase.cancelled': 'Voice download cancelled',
      'voice.dmitri': 'Dmitri',
      'voice.denis': 'Denis',
      'details.summary': 'Local Russian speech for Read aloud',
      'details.progress': '{done} of {total} MB · {percent}%',
      'details.extractingDetail': 'The archive passed SHA-256 verification. Unpacking the pinned model files and checking their hashes.',
      'details.loadingDetail': 'The verified files are in the cache. Loading both voices into memory.',
      'details.checkingDetail': 'Checking the user cache. Already verified files are reused without downloading.',
      'details.readyDetail': 'Models passed SHA-256 verification and are loaded. No internet connection is needed for synthesis.',
      'details.readyHint': 'To hear a reply, use Read aloud under a finished assistant message. Choose the voice for reading here.',
      'details.voices': 'Voice for reading',
      'details.local': 'Speech is synthesized locally on the CPU. Reply text is not sent to a cloud speech service.',
      'details.cancelledDetail': 'Downloaded bytes are kept. Continue to resume the current voice from where it stopped.',
      'details.diagnostic': 'Diagnostic: {message}',
      'action.retry': 'Retry',
      'action.resume': 'Resume',
      'action.cancel': 'Cancel download',
      'action.cancelShort': 'Cancel',
      'action.busy': 'Working…',
      'control.failed': 'Could not send the command. Please try again.',
      'error.offline': 'There is no internet connection and the models are not cached yet. Connect to the internet and press Retry.',
      'error.network': 'Could not reach the download server. Check your connection and press Retry; already downloaded bytes are kept.',
      'error.integrity': 'A voice file did not match its pinned SHA-256 and was rejected. Press Retry to download it again.',
      'error.http': 'The download server returned an error ({status}). If this is temporary, retry later; otherwise check that the pinned source is available.',
      'error.storage': 'Could not write the model to the user cache. Check free disk space and permissions for your DSH profile folder.',
      'error.extraction': 'Could not unpack the voice archive. Press Retry; the verified archive is already cached.',
      'error.runtime-missing': 'The local speech runtime is not installed. Reinstall the Voice Live bundle so its pinned dependencies are present.',
      'error.runtime-version': 'The installed local speech runtime does not match the pinned version. Reinstall the Voice Live bundle.',
      'error.runtime': 'The local speech engine could not be loaded. Check the DSH log or reinstall the bundle.',
      'error.engine': 'Local speech generation failed. Press Retry; if it repeats, check the DSH log.',
      'error.cancelled': 'Download cancelled. Already downloaded bytes are kept.',
      'error.internal': 'Voice preparation failed unexpectedly. Check the DSH log.',
      'error.disconnected': 'No response from the Voice Live part of the DSH host. Reload the page or check that the plugin is still enabled.',
    }

    const ru = {
      'brand': 'Voice Live',
      'composer.ready': 'Локальный голос готов',
      'composer.preparing': '{voice}: {percent}%',
      'composer.checking': 'Voice Live: проверяю голоса…',
      'composer.extracting': 'Voice Live: распаковываю {voice}…',
      'composer.loading': 'Voice Live: загружаю локальный движок…',
      'composer.failed': 'Голос не готов',
      'composer.cancelled': 'Загрузка отменена',
      'composer.disconnected': 'Voice Live недоступен',
      'phase.idle': 'Подготовка к проверке локальных голосов…',
      'phase.checking': 'Проверяю сохранённые голоса…',
      'phase.downloading': 'Загружаю голос {voice}…',
      'phase.extracting': 'Распаковываю голос {voice}…',
      'phase.loading': 'Загружаю локальный речевой движок…',
      'phase.ready': 'Голоса готовы — ответы можно читать вслух',
      'phase.failed': 'Не удалось подготовить локальный голос',
      'phase.cancelled': 'Загрузка голоса отменена',
      'voice.dmitri': 'Дмитрий',
      'voice.denis': 'Денис',
      'details.summary': 'Локальная русская речь для чтения вслух',
      'details.progress': '{done} из {total} МБ · {percent}%',
      'details.extractingDetail': 'Архив прошёл проверку SHA-256. Распаковываю закреплённые файлы модели и проверяю их контрольные суммы.',
      'details.loadingDetail': 'Проверенные файлы уже в кэше. Загружаю оба голоса в память.',
      'details.checkingDetail': 'Проверяю пользовательский кэш. Уже проверенные файлы переиспользуются без повторной загрузки.',
      'details.readyDetail': 'Модели прошли проверку SHA-256 и загружены. Для синтеза интернет не нужен.',
      'details.readyHint': 'Чтобы услышать ответ, нажмите «Прочитать вслух» под готовым сообщением ассистента. Голос для чтения выбирается здесь.',
      'details.voices': 'Голос для чтения',
      'details.local': 'Речь синтезируется локально на CPU. Текст ответа не отправляется в облачный сервис озвучки.',
      'details.cancelledDetail': 'Скачанные байты сохранены. Нажмите «Продолжить», чтобы докачать текущий голос с места остановки.',
      'details.diagnostic': 'Диагностика: {message}',
      'action.retry': 'Повторить',
      'action.resume': 'Продолжить',
      'action.cancel': 'Отменить загрузку',
      'action.cancelShort': 'Отменить',
      'action.busy': 'Выполняю…',
      'control.failed': 'Не удалось отправить команду. Попробуйте ещё раз.',
      'error.offline': 'Интернет недоступен, а модели ещё не скачаны. Включите сеть и нажмите «Повторить».',
      'error.network': 'Не удалось связаться с сервером загрузки. Проверьте соединение и нажмите «Повторить»: уже скачанные байты сохранятся.',
      'error.integrity': 'Файл голоса не совпал с закреплённой суммой SHA-256 и был отклонён. Нажмите «Повторить», чтобы скачать его заново.',
      'error.http': 'Сервер загрузки ответил ошибкой ({status}). Если это временный сбой, повторите позже; иначе проверьте доступность закреплённого источника.',
      'error.storage': 'Не удалось записать модель в пользовательский кэш. Проверьте свободное место и права на папку профиля DSH.',
      'error.extraction': 'Не удалось распаковать архив голоса. Нажмите «Повторить»: проверенный архив уже сохранён в кэше.',
      'error.runtime-missing': 'Локальный речевой движок не установлен. Переустановите бандл Voice Live, чтобы его зависимости были на месте.',
      'error.runtime-version': 'Установленная версия локального движка не совпадает с закреплённой. Переустановите бандл Voice Live.',
      'error.runtime': 'Не удалось загрузить локальный речевой движок. Проверьте журнал DSH или переустановите бандл.',
      'error.engine': 'Локальный синтез речи завершился ошибкой. Нажмите «Повторить»; если ошибка повторяется, проверьте журнал DSH.',
      'error.cancelled': 'Загрузка отменена. Уже скачанные байты сохранены.',
      'error.internal': 'Подготовка голоса неожиданно завершилась ошибкой. Проверьте журнал DSH.',
      'error.disconnected': 'Нет ответа от Voice Live в процессе DSH. Обновите страницу или проверьте, что плагин всё ещё включён.',
    }

    const T = {
      root: {
        display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0, maxWidth: '100%',
        color: 'var(--dsw-alias-label-secondary)', fontSize: 'calc(var(--dsh-content-font-size-secondary, 13px) - 1px)',
        lineHeight: 'calc(20px + var(--dsh-content-font-delta-secondary, 0px))', fontVariantNumeric: 'tabular-nums',
      },
      text: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
      dot: (color) => ({ width: '7px', height: '7px', borderRadius: '50%', backgroundColor: color, flex: 'none' }),
      track: (width) => ({
        width: width ?? '72px', height: '4px', flex: 'none', borderRadius: '999px',
        backgroundColor: 'var(--dsw-alias-border-l1)', overflow: 'hidden',
      }),
      fill: (percent, color) => ({
        width: `${Math.max(0, Math.min(100, percent))}%`, height: '100%', borderRadius: '999px',
        backgroundColor: color ?? 'var(--dsw-alias-brand-primary)', transition: 'width 180ms ease',
      }),
      button: {
        border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: '6px',
        padding: '1px 8px', background: 'transparent', color: 'var(--dsw-alias-label-primary)',
        font: 'inherit', fontSize: 'inherit', lineHeight: 'inherit', cursor: 'pointer', flex: 'none',
      },
      buttonLarge: {
        border: '0.5px solid var(--dsw-alias-border-l2)', borderRadius: '6px',
        padding: '4px 12px', background: 'transparent', color: 'var(--dsw-alias-label-primary)',
        font: 'inherit', fontSize: '13px', cursor: 'pointer',
      },
      details: {
        display: 'grid', gap: '10px', boxSizing: 'border-box', width: '100%', maxWidth: '560px',
        padding: '12px 14px', border: '0.5px solid var(--dsw-alias-border-l1)', borderRadius: '10px',
        backgroundColor: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-label-primary)',
        fontSize: '13px', lineHeight: '1.5',
      },
      detailsHead: { display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600 },
      detailsBody: { margin: 0, color: 'var(--dsw-alias-label-secondary)' },
      detailsRow: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px 12px' },
      detailsActions: { display: 'flex', flexWrap: 'wrap', gap: '8px' },
      code: {
        display: 'inline-block', padding: '1px 6px', borderRadius: '5px',
        border: '0.5px solid var(--dsw-alias-border-l1)', color: 'var(--dsw-alias-label-secondary)',
        fontSize: '12px', overflowWrap: 'anywhere',
      },
      voiceChip: {
        display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '1px 8px', borderRadius: '999px',
        border: '0.5px solid var(--dsw-alias-border-l1)', color: 'var(--dsw-alias-label-primary)', fontSize: '12px',
      },
    }

    function voiceLabel(t, data, id) {
      const voice = data?.voices?.find(candidate => candidate.id === id)
      const translated = t(`voice.${id}`)
      if (translated !== `voice.${id}`) return translated
      return voice?.names?.ru ?? voice?.names?.en ?? id
    }

    function phaseColor(phase) {
      if (phase === 'ready') return 'var(--dsw-alias-state-success-primary)'
      if (phase === 'failed') return 'var(--dsw-alias-state-error-primary)'
      if (phase === 'cancelled' || phase === 'idle') return 'var(--dsw-alias-state-warn-primary)'
      return 'var(--dsw-alias-brand-primary)'
    }

    function errorText(t, error) {
      if (!error) return t('phase.failed')
      const key = `error.${error.code}`
      const translated = t(key, { status: error.status ?? '' })
      if (translated !== key) return translated
      return error.message || t('error.internal')
    }

    function usePreparation() {
      const [snapshot, setSnapshot] = React.useState({ loading: true, data: null, transportError: null })
      const [generation, setGeneration] = React.useState(0)
      const refresh = React.useCallback(() => { setGeneration(value => value + 1) }, [])
      React.useEffect(() => {
        let alive = true
        let timer
        const poll = async () => {
          try {
            const response = await fetch(`${ROUTE}/status`, {
              method: 'GET', credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' },
            })
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            const data = await response.json()
            if (!alive) return
            setSnapshot({ loading: false, data, transportError: null })
            const interval = data.phase === 'ready' ? 4000 : (data.phase === 'failed' || data.phase === 'cancelled' ? 3000 : 350)
            timer = setTimeout(poll, interval)
          } catch (error) {
            if (!alive) return
            setSnapshot(previous => ({ loading: false, data: previous.data, transportError: error instanceof Error ? error.message : String(error) }))
            timer = setTimeout(poll, 2000)
          }
        }
        void poll()
        return () => { alive = false; clearTimeout(timer) }
      }, [generation])
      return [snapshot, refresh]
    }

    async function sendControl(action, token, payload) {
      const response = await fetch(`${ROUTE}/${action}`, {
        method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: payload === undefined
          ? { 'x-voice-live-control': token }
          : { 'x-voice-live-control': token, 'content-type': 'application/json' },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
      })
      let result
      try { result = await response.json() } catch { result = null }
      if (!response.ok) throw new Error(result?.error ?? `HTTP ${response.status}`)
      return result
    }

    function useControl(data, refresh) {
      const [busy, setBusy] = React.useState(false)
      const [failed, setFailed] = React.useState(false)
      const run = React.useCallback(async (action, payload) => {
        if (!data?.controlToken) return
        setBusy(true)
        setFailed(false)
        try {
          await sendControl(action, data.controlToken, payload)
          refresh()
        } catch (_error) {
          setFailed(true)
        } finally {
          setBusy(false)
        }
      }, [data?.controlToken, refresh])
      return { busy, failed, run }
    }

    function ProgressBar({ percent, color, label }) {
      return h('div', {
        role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100,
        'aria-valuenow': Math.round(percent), style: T.track(),
      }, h('div', { style: T.fill(percent, color) }))
    }

    function ComposerStatus(props) {
      const { t } = props
      const [snapshot, refresh] = usePreparation()
      const data = snapshot.transportError ? null : snapshot.data
      const control = useControl(data, refresh)
      const phase = snapshot.loading ? 'checking' : (data?.phase ?? 'disconnected')
      const controlAlert = control.failed
        ? h('span', { role: 'alert', style: { ...T.text, color: 'var(--dsw-alias-state-error-primary)' } }, t('control.failed'))
        : null
      const cancelButton = data?.canCancel === true && data?.controlToken
        ? h('button', {
          type: 'button', style: { ...T.button, opacity: control.busy ? 0.5 : 1 }, disabled: control.busy,
          onClick: () => { void control.run('cancel') },
        }, control.busy ? t('action.busy') : t('action.cancelShort'))
        : null
      if (snapshot.transportError && !snapshot.loading) {
        return h('div', { style: T.root, role: 'status' },
          h('span', { style: T.dot('var(--dsw-alias-state-error-primary)'), 'aria-hidden': true }),
          h('span', { style: T.text }, t('composer.disconnected')))
      }
      if (phase === 'ready') {
        return h('div', { style: T.root, role: 'status', title: `${t('brand')} · ${t('details.readyDetail')}` },
          h('span', { style: T.dot(phaseColor(phase)), 'aria-hidden': true }),
          h('span', { style: T.text }, t('composer.ready')))
      }
      if (phase === 'failed' || phase === 'cancelled') {
        const error = data?.error
        const label = phase === 'cancelled' ? t('composer.cancelled') : t('composer.failed')
        const reason = error ? errorText(t, error) : ''
        const retryable = phase === 'cancelled' || data?.retryable !== false
        return h('div', { style: T.root, role: 'status' },
          h('span', { style: T.dot(phaseColor(phase)), 'aria-hidden': true }),
          h('span', { style: T.text }, reason ? `${label}: ${reason}` : label),
          retryable && data?.controlToken ? h('button', {
            type: 'button', style: { ...T.button, opacity: control.busy ? 0.5 : 1 }, disabled: control.busy,
            onClick: () => { void control.run('retry') },
          }, control.busy ? t('action.busy') : (phase === 'cancelled' ? t('action.resume') : t('action.retry'))) : null,
          controlAlert)
      }
      if (phase === 'downloading') {
        const voice = voiceLabel(t, data, data?.currentVoice)
        const percent = data?.percent ?? 0
        const text = t('composer.preparing', { voice, percent: Math.floor(percent) })
        return h('div', { style: T.root, role: 'status' },
          h('span', { style: T.dot(phaseColor(phase)), 'aria-hidden': true }),
          h('span', { style: T.text }, `${t('brand')}: ${t('phase.downloading', { voice })}`),
          h(ProgressBar, { percent, label: text }),
          cancelButton,
          controlAlert)
      }
      const voice = data?.currentVoice ? voiceLabel(t, data, data.currentVoice) : ''
      const text = phase === 'extracting' ? t('composer.extracting', { voice }) : (phase === 'loading' ? t('composer.loading') : t('composer.checking'))
      return h('div', { style: T.root, role: 'status' },
        h('span', { style: T.dot(phaseColor(phase)), 'aria-hidden': true }),
        h('span', { style: T.text }, text),
        cancelButton,
        controlAlert)
    }

    function DetailsCard(props) {
      const { t } = props
      const [snapshot, refresh] = usePreparation()
      const data = snapshot.transportError ? null : snapshot.data
      const control = useControl(data, refresh)
      const phase = snapshot.loading ? 'checking' : (data?.phase ?? 'disconnected')
      const voice = data?.currentVoice ? voiceLabel(t, data, data.currentVoice) : ''
      const percent = data?.percent ?? 0
      const fmt = new Intl.NumberFormat(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
      const error = data?.error
      const errorMessage = phase === 'disconnected' ? t('error.disconnected') : errorText(t, error)
      const retryable = phase === 'cancelled' || (phase === 'failed' && data?.retryable !== false)
      const title = snapshot.transportError
        ? t('composer.disconnected')
        : (phase === 'ready' ? t('phase.ready') : phase === 'failed' ? t('phase.failed') : phase === 'cancelled' ? t('phase.cancelled')
          : phase === 'downloading' ? t('phase.downloading', { voice }) : phase === 'extracting' ? t('phase.extracting', { voice }) : phase === 'loading' ? t('phase.loading') : t('phase.checking'))

      let body
      if (phase === 'ready') {
        const selectedVoice = data.selectedVoice
        body = h(React.Fragment, null,
          h('div', { style: T.detailsRow },
            h('span', { style: T.detailsBody }, `${t('details.voices')}:`),
            ...(data.voices ?? []).map(candidate => {
              const chosen = candidate.id === selectedVoice
              return h('button', {
                key: candidate.id, type: 'button', 'aria-pressed': chosen, disabled: control.busy,
                style: {
                  ...T.voiceChip, cursor: control.busy ? 'default' : 'pointer',
                  borderColor: chosen ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l1)',
                  color: chosen ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-secondary)',
                  fontWeight: chosen ? 600 : 400, fontFamily: 'inherit',
                },
                onClick: () => { void control.run('select-voice', { voice: candidate.id }) },
              }, h('span', { style: T.dot(chosen ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-idle-primary)'), 'aria-hidden': true }),
              voiceLabel(t, data, candidate.id))
            })),
          h('p', { style: T.detailsBody }, t('details.readyDetail')),
          h('p', { style: T.detailsBody }, t('details.readyHint')),
          h('p', { style: T.detailsBody }, t('details.local')))
      } else if (phase === 'failed' || phase === 'cancelled') {
        body = h(React.Fragment, null,
          h('p', { style: T.detailsBody }, errorMessage),
          phase === 'cancelled' ? h('p', { style: T.detailsBody }, t('details.cancelledDetail')) : null,
          error?.message && phase !== 'cancelled' ? h('span', { style: T.code, title: error.message }, t('details.diagnostic', { message: `${error.code}: ${error.message}` })) : null)
      } else if (phase === 'downloading') {
        body = h('p', { style: T.detailsBody }, t('details.progress', {
          done: fmt.format((data?.completedBytes ?? 0) / 1048576), total: fmt.format((data?.totalBytes ?? 0) / 1048576), percent: fmt.format(percent),
        }))
      } else {
        const detail = phase === 'extracting' ? t('details.extractingDetail') : phase === 'loading' ? t('details.loadingDetail') : t('details.checkingDetail')
        body = h('p', { style: T.detailsBody }, snapshot.transportError ? errorMessage : detail)
      }

      const showProgress = phase === 'downloading' || phase === 'extracting' || phase === 'loading'
      const showCancel = data?.canCancel === true && !snapshot.transportError
      const showRetry = retryable && data?.controlToken && !snapshot.transportError
      const busy = control.busy
      return h('section', { style: T.details, 'aria-label': t('brand') },
        h('div', { style: { ...T.detailsHead, color: phase === 'ready' ? 'var(--dsw-alias-state-success-primary)' : (phase === 'failed' ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-label-primary)') } },
          h('span', { style: T.dot(phaseColor(phase)), 'aria-hidden': true }),
          h('span', { role: 'status' }, title)),
        showProgress ? h('div', { role: 'progressbar', 'aria-label': title, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(percent), style: T.track('100%') },
          h('div', { style: T.fill(percent, phase === 'ready' ? 'var(--dsw-alias-state-success-primary)' : undefined) })) : null,
        body,
        (showCancel || showRetry) ? h('div', { style: T.detailsActions },
          showRetry ? h('button', {
            type: 'button', style: { ...T.buttonLarge, opacity: busy ? 0.5 : 1 }, disabled: busy,
            onClick: () => { void control.run('retry') },
          }, busy ? t('action.busy') : (phase === 'cancelled' ? t('action.resume') : t('action.retry'))) : null,
          showCancel ? h('button', {
            type: 'button', style: { ...T.buttonLarge, opacity: busy ? 0.5 : 1 }, disabled: busy,
            onClick: () => { void control.run('cancel') },
          }, busy ? t('action.busy') : t('action.cancel')) : null) : null,
        control.failed ? h('div', { role: 'alert', style: { color: 'var(--dsw-alias-state-error-primary)', fontSize: '12px' } }, t('control.failed')) : null)
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en, ru }))
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock', id: 'voice-live-tts-status', order: 5, locale: NS,
        }, ComposerStatus))
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config', key: BUNDLE, locale: NS,
        }, DetailsCard))
      },
    }
  },
})
