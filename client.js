/**
 * Client half of the Socratic prompt enhance bundle.
 *
 * Two registrations, one store:
 *  - `conversation.input.trailing` — the button immediately left of Send, with
 *    `conversation.input.right` as the fallback when that seat is absent.
 *  - `conversation.input.dock` — the review panel above the composer card, and
 *    the undo/redo chip that appears after an apply.
 *
 * The Host streams NDJSON: `preview` frames carry the cumulative answer,
 * `restart` voids it because a repair call went out, and `done` or `error`
 * terminates. `done` keeps `⟦refN⟧` markers in the text and names the reference
 * each one stands for; Apply resolves every marker back to its chip's clipboard
 * text and writes the whole semantic document at once.
 *
 * Nothing is written to the draft before the person presses Apply. The write
 * itself goes through the standard `inputActions.setDraft`, guarded by the
 * draft revision captured when the rewrite started, because a programmatic
 * write is not an undoable step of the editor's own history. When the write
 * carries reference chips it is verified on the next tick and rolled back if
 * they did not come back. A failed reference round trip, or a runtime with no
 * object write, disables the feature for reference drafts for the rest of the
 * page session — text-only drafts keep working.
 *
 * @module dsh-socratic-prompt-enhance/client
 */
window.__ModuleLoader__.load({
  id: 'dsh-socratic-prompt-enhance',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'dsh-socratic-prompt-enhance'
    const ROUTE = '/api/dsh-socratic-prompt-enhance.rewrite'
    const BUSY_PHASES = new Set(['adjudicating', 'claimed', 'submitting', 'sending'])
    const EMPTY_RESULT_CODES = new Set(['empty-result', 'empty-draft'])

    // ---------------------------------------------------------------- strings

    const DICTS = {
      en: {
        'button.tooltip': 'Improve this prompt',
        'button.busy': 'Unavailable while a send is in progress.',
        'button.empty': 'Write something first, then improve it.',
        'button.referencesUnsupported': 'This build cannot write reference chips back into the composer, so a draft with references cannot be rewritten.',
        'panel.title': 'Socratic prompt enhance',
        'panel.running': 'Rewriting…',
        'panel.review': 'Review before applying. Nothing has changed in your draft yet.',
        'panel.draft': 'Your draft',
        'panel.result': 'Rewritten prompt',
        'panel.readAs': 'Read as: {label}',
        'panel.assumed': 'I assumed: {reading}',
        'panel.legend': 'References: {entries}',
        'panel.legendEntry': '{marker} = {label}',
        'panel.intentLabel': 'What should this actually achieve?',
        'panel.intentPlaceholder': 'Optional. One line of intent or a correction, folded into the rewrite.',
        'panel.refine': 'Refine',
        'panel.apply': 'Apply',
        'panel.cancel': 'Cancel',
        'panel.retry': 'Retry',
        'panel.close': 'Close',
        'panel.stale': 'The draft changed after this rewrite started. Retry to improve the current text.',
        'panel.hostOlder': 'The Host half of this plugin is older than its client half, so your Session id never reached the provider. Restart DSH — a page refresh is not enough.',
        'panel.emptyResult': 'The model returned nothing. Its route may be rate-limited or out of quota: check the model in the composer, then Retry, or Cancel and keep your text.',
        'panel.error': 'The rewrite failed',
        'panel.rejected': 'The rewrite was refused',
        'panel.markerMissing': 'Cannot apply: the marker {marker} is no longer in the rewritten prompt. Put it back where the reference belongs, or cancel.',
        'panel.markerDuplicate': 'Cannot apply: the marker {marker} appears more than once in the rewritten prompt. Keep exactly one.',
        'panel.referenceGone': 'Cannot apply: the draft no longer holds the reference {marker}. Retry the rewrite.',
        'panel.chipsMismatch': 'Cannot apply: the draft and this rewrite no longer share the same reference chips. Retry the rewrite.',
        'panel.chipsLost': 'The reference chips did not come back after applying, so your draft was restored. Retry the rewrite.',
        'chip.enhanced': 'Prompt rewritten',
        'chip.undone': 'Rewrite undone',
        'chip.undo': 'Undo',
        'chip.redo': 'Redo',
        'chip.dismiss': 'Dismiss',
        'chip.stale': 'The draft changed since this rewrite, so undo would overwrite your edits.',
        'model.inherit': 'Same as this chat',
        'model.missing': '{name} (saved, not in the current list)',
        'model.hint': 'Blank means the rewrite uses the model of the chat you are in.',
        'model.loading': 'Loading the model list…',
        'model.failed': 'The model list could not load. Enter a provider and a model instead.',
        'model.providerLabel': 'Provider',
        'model.modelLabel': 'Model',
        'model.restartNote': 'Saving restarts the plugin. Your draft is not affected.',
        'ask.heading': 'A few questions first',
        'ask.intro': 'Answer what you can; every answer is optional. Skip sends your draft to be rewritten as it is.',
        'ask.loading': 'Finding the questions that would change the result…',
        'ask.why': 'Why this matters: {why}',
        'ask.answerPlaceholder': 'Your answer',
        'ask.rewriteWithAnswers': 'Rewrite with these answers',
        'ask.skip': 'Skip, just rewrite',
        'ask.stale': 'The draft changed after these questions arrived. Close and ask again.',
      },
      zh: {
        'button.tooltip': '改写这条提示词',
        'button.busy': '发送进行中，暂时不可用。',
        'button.empty': '先写点内容，再改写。',
        'button.referencesUnsupported': '当前构建无法把引用写回输入框，所以带引用的草稿不能改写。',
        'panel.title': '苏格拉底式提示词增强',
        'panel.running': '正在改写…',
        'panel.review': '确认后再应用，草稿目前没有被修改。',
        'panel.draft': '你的草稿',
        'panel.result': '改写后的提示词',
        'panel.readAs': '理解为：{label}',
        'panel.assumed': '我的假定：{reading}',
        'panel.legend': '引用：{entries}',
        'panel.legendEntry': '{marker} = {label}',
        'panel.intentLabel': '你真正想达成什么？',
        'panel.intentPlaceholder': '可选。写一行意图或修正，会一并纳入改写。',
        'panel.refine': '按意图改写',
        'panel.apply': '应用',
        'panel.cancel': '取消',
        'panel.retry': '重试',
        'panel.close': '关闭',
        'panel.stale': '改写开始后草稿被改动了。请重试，改写当前文本。',
        'panel.hostOlder': '插件的 Host 部分比客户端旧，会话标识没有传到模型服务。请重启 DSH，刷新页面不够。',
        'panel.emptyResult': '模型没有返回内容。当前模型可能被限流或配额用尽：请检查输入框里的模型，然后重试，或取消并保留原文。',
        'panel.error': '改写失败',
        'panel.rejected': '改写被拒绝',
        'panel.markerMissing': '无法应用：改写后的提示词里已经没有标记 {marker}。请把它放回引用所在的位置，或取消。',
        'panel.markerDuplicate': '无法应用：改写后的提示词里 {marker} 出现了不止一次，请只保留一个。',
        'panel.referenceGone': '无法应用：草稿里已经没有 {marker} 对应的引用。请重试改写。',
        'panel.chipsMismatch': '无法应用：草稿中的引用与这次改写已经对不上。请重试改写。',
        'panel.chipsLost': '应用后引用没有恢复，草稿已还原。请重试改写。',
        'chip.enhanced': '提示词已改写',
        'chip.undone': '已撤销改写',
        'chip.undo': '撤销',
        'chip.redo': '重做',
        'chip.dismiss': '关闭',
        'chip.stale': '改写后草稿又被修改，撤销会覆盖你的改动。',
        'model.inherit': '与当前对话相同',
        'model.missing': '{name}（已保存，但不在当前列表中）',
        'model.hint': '留空则改写使用当前对话所用的模型。',
        'model.loading': '正在加载模型列表…',
        'model.failed': '无法加载模型列表。请改为填写服务商和模型。',
        'model.providerLabel': '服务商',
        'model.modelLabel': '模型',
        'model.restartNote': '保存会重启本插件，你的草稿不受影响。',
        'ask.heading': '先回答几个问题',
        'ask.intro': '能答的就答，每一题都可以不答。跳过则按原稿直接改写。',
        'ask.loading': '正在找出会改变结果的问题…',
        'ask.why': '为什么重要：{why}',
        'ask.answerPlaceholder': '你的回答',
        'ask.rewriteWithAnswers': '按这些回答改写',
        'ask.skip': '跳过，直接改写',
        'ask.stale': '草稿在这些问题出现后被改动了。请关闭后重新提问。',
      },
    }

    // --------------------------------------------------------------- protocol

    /** Apply `{name}` template params the way the locale service does. */
    function fill(template, params) {
      if (params === undefined) return template
      return template.replace(/\{(\w+)\}/g, (match, name) =>
        Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match)
    }

    /** Count the literal occurrences of a marker; 0 for an empty needle. */
    function countOf(text, needle) {
      if (needle === '') return 0
      return text.split(needle).length - 1
    }

    /** Convert one runtime occurrence into the persisted reference shape. */
    function toReference(occurrence) {
      return {
        source: occurrence.source,
        ref: occurrence.ref,
        offset: occurrence.offset,
        length: occurrence.length,
        label: occurrence.label,
        clipboardText: occurrence.clipboardText,
        ...(occurrence.appearance === undefined ? {} : { appearance: occurrence.appearance }),
      }
    }

    /**
     * Quote nodes the editor is holding. `InputState` publishes occurrences only,
     * so the quotes come from the shell's own draft snapshot; without it a quote
     * still applies, it just flattens to text and cannot be restored on undo.
     * @param {any} inputActions - the composer actions, or undefined.
     * @param {string} text - the draft these quotes belong to.
     * @returns {{ offset: number, length: number, text: string }[]} the quotes, or none.
     */
    function readQuotes(inputActions, text) {
      try {
        const snapshot = inputActions === undefined ? undefined : inputActions.draftSnapshot
        if (snapshot === null || typeof snapshot !== 'object') return []
        // Only trust a snapshot of this exact draft; a stale one would place a
        // quote node over text it never owned.
        if (snapshot.text !== text || !Array.isArray(snapshot.quotes)) return []
        return snapshot.quotes
          .filter(quote => quote !== null && typeof quote === 'object'
            && Number.isInteger(quote.offset) && Number.isInteger(quote.length)
            && typeof quote.text === 'string')
          .map(quote => ({ offset: quote.offset, length: quote.length, text: quote.text }))
      } catch {
        return []
      }
    }

    /** The semantic document behind one input state: text, chips and quotes. */
    function documentOf(input, inputActions) {
      const text = input !== undefined && typeof input.draft === 'string' ? input.draft : ''
      const occurrences = input !== undefined && Array.isArray(input.occurrences) ? input.occurrences : []
      const quotes = readQuotes(inputActions, text)
      return {
        text,
        references: occurrences.map(toReference),
        ...(quotes.length === 0 ? {} : { quotes }),
      }
    }

    /**
     * What this draft's chips look like to the Host: the identity round trip and
     * the range the Host replaces with a marker. Offsets are clipboard-text
     * coordinates, so they index the same `text` string that is posted.
     * @param {any} input - the input state, or undefined.
     * @returns {{ occurrenceId: string, start: number, end: number }[]} ranges, in clipboard order.
     */
    function requestReferences(input) {
      if (input === undefined || !Array.isArray(input.occurrences)) return []
      const references = []
      for (const occurrence of input.occurrences) {
        if (occurrence === null || typeof occurrence !== 'object') continue
        if (!Number.isFinite(occurrence.occurrenceId)) continue
        if (!Number.isFinite(occurrence.offset) || !Number.isFinite(occurrence.length)) continue
        if (occurrence.length <= 0) continue
        references.push({
          // The Host speaks string occurrence ids; the editor's are numbers.
          occurrenceId: String(occurrence.occurrenceId),
          start: occurrence.offset,
          end: occurrence.offset + occurrence.length,
          source: occurrence.source,
          ref: occurrence.ref,
          label: occurrence.label,
          clipboardText: occurrence.clipboardText,
          ...(occurrence.appearance === undefined ? {} : { appearance: occurrence.appearance }),
        })
      }
      return references
    }

    /** Read the terminal frame's `references` list, dropping malformed entries. */
    function readReferences(value) {
      if (!Array.isArray(value)) return []
      const references = []
      for (const entry of value) {
        if (entry === null || typeof entry !== 'object') continue
        if (typeof entry.marker !== 'string' || entry.marker === '') continue
        // The Host echoes the string id the request carried; tolerate a number
        // as well so a future Host that keeps the editor's integer still works.
        const raw = entry.occurrenceId
        const occurrenceId = typeof raw === 'string'
          ? raw
          : typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : ''
        if (occurrenceId === '') continue
        references.push({ occurrenceId, marker: entry.marker })
      }
      return references
    }

    /** Read the trailer the Host lifted out of the model answer. */
    function readMeta(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
      return {
        label: typeof value.label === 'string' ? value.label : null,
        reading: typeof value.reading === 'string' ? value.reading : null,
        confidence: value.confidence === 'low' ? 'low' : value.confidence === 'high' ? 'high' : null,
      }
    }

    // ------------------------------------------------------------------ store

    /** One immutable snapshot plus a listener set; the two slots share it. */
    function createStore() {
      let state = {
        phase: 'idle',
        source: '',
        sourceRev: 0,
        text: '',
        /** `[{ occurrenceId, marker }]`, ascending by marker position at generation. */
        references: [],
        /** `{ label, reading, confidence }`, or null when the answer carried none. */
        meta: null,
        error: null,
        errorCode: null,
        /** A localized Apply refusal, shown beside the editable preview. */
        applyError: null,
        /**
         * Set for the rest of the page session once a reference write or its
         * verification fails: this build cannot round-trip chips, so reference
         * drafts are no longer offered. Never cleared by Retry.
         */
        referencesUnsupported: false,
        chip: null,
        route: null,
        /** Socratic questions from an ask round: `[{ question, why }]`. */
        questions: [],
        /** One answer per question, same order; blank entries are never sent. */
        answers: [],
        /** Draft and revision the questions were asked about; a change makes them stale. */
        askSource: '',
        askRev: 0,
        /** A suggestion chip armed over typed text: `index:chip`, cleared by the second click. */
        pendingChip: null,
      }
      const listeners = new Set()
      return {
        get: () => state,
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set(patch) {
          state = { ...state, ...patch }
          for (const listener of listeners) listener()
        },
      }
    }

    /** The in-flight rewrite, kept outside React state so Cancel can abort it. */
    let activeRequest = null

    function cancelRequest() {
      if (activeRequest !== null) {
        try { activeRequest.abort() } catch { /* already settled */ }
        activeRequest = null
      }
    }

    /**
     * Ask the Socratic questions for one draft. Never touches the composer: it
     * only fills the panel's `asking` state. Any failure ends the round quietly,
     * so the person can still rewrite straight away.
     * @param {ReturnType<typeof createStore>} store - shared store.
     * @param {{ text: string, rev: number, sessionId?: string, route?: any }} request - the draft snapshot and route.
     */
    async function runAsk(store, request) {
      cancelRequest()
      const controller = new AbortController()
      activeRequest = controller
      store.set({
        phase: 'asking',
        askSource: request.text,
        askRev: request.rev,
        questions: [],
        answers: [],
        text: '',
        references: [],
        meta: null,
        error: null,
        errorCode: null,
        applyError: null,
        route: request.route === undefined ? null : request.route,
      })
      try {
        const response = await fetch(ROUTE, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            mode: 'ask',
            text: request.text,
            sessionId: request.sessionId,
            ...(request.route === null || request.route === undefined ? {} : {
              provider: request.route.provider,
              model: request.route.model,
              ...(typeof request.route.reasoningEffort === 'string' ? { reasoningEffort: request.route.reasoningEffort } : {}),
            }),
          }),
          signal: controller.signal,
        })
        // The route streams NDJSON (one JSON frame per line). Read the whole body
        // and keep the last terminal frame; a host error must stay visible.
        const body = await response.text()
        if (activeRequest !== controller) return
        const frames = readFrames(body)
        const terminal = frames.length === 0 ? undefined : frames[frames.length - 1]
        if (terminal !== undefined && terminal.type === 'error') {
          store.set({
            phase: 'error',
            errorCode: typeof terminal.code === 'string' ? terminal.code : 'model-failed',
            error: typeof terminal.message === 'string' ? terminal.message : null,
            questions: [], answers: [], askSource: '',
            text: '', references: [], meta: null,
          })
          return
        }
        if (!response.ok && terminal === undefined) {
          store.set({
            phase: 'error',
            errorCode: 'http-failed',
            error: `The question round failed with status ${response.status}.`,
            questions: [], answers: [], askSource: '',
            text: '', references: [], meta: null,
          })
          return
        }
        const questions = readQuestions(terminal)
        if (questions.length === 0) {
          // A clear draft: nothing to ask. Compose now, so the person gets a preview
          // and Apply instead of a silent return to idle.
          store.set({ phase: 'idle', questions: [], answers: [], askSource: '' })
          void runRewrite(store, {
            text: request.text,
            rev: request.rev,
            intent: '',
            sessionId: request.sessionId,
            route: request.route,
            references: request.references,
          })
          return
        }
        store.set({ phase: 'asking', questions, answers: questions.map(() => '') })
      } catch (error) {
        if (controller.signal.aborted) {
          if (activeRequest === null || activeRequest === controller) {
            store.set({ phase: 'idle', questions: [], answers: [], askSource: '' })
          }
          return
        }
        store.set({ phase: 'idle', questions: [], answers: [], askSource: '' })
      } finally {
        if (activeRequest === controller) activeRequest = null
      }
    }

    /**
     * Split an NDJSON body into its parsed frames, in order. Lines that do not
     * parse are skipped; the terminal frame is decided by the caller.
     * @param {string} body - the raw response text.
     * @returns {any[]} the parsed frames.
     */
    function readFrames(body) {
      const frames = []
      for (const line of String(body).split('\n')) {
        const trimmed = line.trim()
        if (trimmed === '') continue
        try { frames.push(JSON.parse(trimmed)) } catch { /* skip a bad line */ }
      }
      return frames
    }

    /**
     * Read the ask response into `[{ question, why }]`. Malformed output yields
     * none, which only skips the round.
     * @param {unknown} payload - the parsed JSON body.
     * @returns {{ question: string, why: string }[]}
     */
    function readQuestions(payload) {
      if (payload === null || typeof payload !== 'object') return []
      const list = Array.isArray(payload.questions) ? payload.questions : []
      return list
        .filter(item => item !== null && typeof item === 'object'
          && typeof item.question === 'string' && item.question.trim() !== '')
        .slice(0, 3)
        .map(item => ({
          question: item.question.slice(0, 300),
          why: typeof item.why === 'string' ? item.why.slice(0, 300) : '',
          suggestions: Array.isArray(item.suggestions)
            ? item.suggestions.filter(x => typeof x === 'string' && x.trim() !== '').slice(0, 3).map(x => x.slice(0, 60))
            : [],
        }))
    }

    /**
     * Stream one rewrite into the store.
     * @param {ReturnType<typeof createStore>} store - shared store.
     * @param {{ text: string, rev: number, intent: string, sessionId?: string, route?: any, references?: any[], answers?: string[] }} request - draft snapshot, optional intent, the reference ranges the Host replaces, and any answers to the ask round.
     */
    async function runRewrite(store, request) {
      cancelRequest()
      const controller = new AbortController()
      activeRequest = controller
      const references = Array.isArray(request.references) ? request.references : []
      store.set({
        phase: 'running',
        source: request.text,
        sourceRev: request.rev,
        text: '',
        references: [],
        meta: null,
        error: null,
        errorCode: null,
        applyError: null,
        route: request.route === undefined ? null : request.route,
      })
      let settled = false
      try {
        const response = await fetch(ROUTE, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            mode: 'compose',
            text: request.text,
            intent: request.intent,
            sessionId: request.sessionId,
            ...(references.length === 0 ? {} : { references }),
            ...(Array.isArray(request.answers) && request.answers.length > 0 ? { answers: request.answers } : {}),
            ...(request.route === null || request.route === undefined ? {} : {
              provider: request.route.provider,
              model: request.route.model,
              ...(typeof request.route.reasoningEffort === 'string' ? { reasoningEffort: request.route.reasoningEffort } : {}),
            }),
          }),
          signal: controller.signal,
        })
        if (!response.ok) {
          // Refusals before the stream are still plain JSON with an HTTP status.
          let payload
          try { payload = await response.json() } catch { payload = undefined }
          const refused = response.status >= 400 && response.status < 500
          store.set({
            phase: 'error',
            errorCode: payload && typeof payload.code === 'string' ? payload.code : (refused ? 'http-refused' : 'http-failed'),
            // A refusal with no host message stays null, so the panel words it from the dictionary.
            error: payload && typeof payload.message === 'string'
              ? payload.message
              : refused ? null : `The rewrite request failed with status ${response.status}.`,
            errorStatus: response.status,
            text: '',
            references: [],
            meta: null,
          })
          return
        }
        if (response.body === null) throw new Error('The rewrite response carried no body.')
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        const handle = (frame) => {
          if (settled) return
          if (frame === null || typeof frame !== 'object') return
          if (frame.type === 'preview') {
            if (typeof frame.text === 'string') {
              // Cumulative by contract: replace, never append.
              store.set({ phase: 'running', text: frame.text })
            }
            return
          }
          if (frame.type === 'restart') {
            // A repair call replaced the answer, so the previewed text is void.
            store.set({ phase: 'running', text: '', references: [], meta: null })
            return
          }
          if (frame.type === 'done') {
            settled = true
            const text = typeof frame.text === 'string' ? frame.text : ''
            const meta = readMeta(frame.meta)
            if (text.trim() === '') {
              store.set({ phase: 'error', errorCode: 'empty-result', error: null, text: '', references: [], meta: null })
              return
            }
            store.set({
              phase: 'ready',
              text,
              references: readReferences(frame.references),
              meta,
              error: null,
              errorCode: null,
              applyError: null,
            })
            return
          }
          if (frame.type === 'error') {
            settled = true
            store.set({
              phase: 'error',
              errorCode: typeof frame.code === 'string' ? frame.code : 'model-failed',
              error: typeof frame.message === 'string' ? frame.message : null,
              text: '',
              references: [],
              meta: null,
            })
          }
        }
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          let newline = buffer.indexOf('\n')
          while (newline >= 0) {
            const line = buffer.slice(0, newline).trim()
            buffer = buffer.slice(newline + 1)
            newline = buffer.indexOf('\n')
            if (line === '') continue
            let frame
            try { frame = JSON.parse(line) } catch { continue }
            handle(frame)
          }
          if (settled) {
            try { await reader.cancel() } catch { /* already closed */ }
            break
          }
        }
        if (!settled) {
          store.set({ phase: 'error', errorCode: 'model-failed', error: null, text: '', references: [], meta: null })
        }
      } catch (error) {
        if (settled) return
        if (controller.signal.aborted) {
          // A newer rewrite (or Cancel, which resets the store itself) owns the
          // state now; only a request that is still the active one may reset it.
          if (activeRequest === null || activeRequest === controller) {
            store.set({
              phase: 'idle', text: '', references: [], meta: null,
              error: null, errorCode: null, applyError: null,
            })
          }
          return
        }
        store.set({
          phase: 'error',
          errorCode: 'rewrite-failed',
          error: error && error.message ? error.message : String(error),
          text: '',
          references: [],
          meta: null,
        })
      } finally {
        if (activeRequest === controller) activeRequest = null
      }
    }

    // ------------------------------------------------------------------ style

    const CSS = [
      // `order` keeps the fallback seat (the right-hand group) immediately after
      // the model selector. The preferred seat, `conversation.input.trailing`,
      // lands directly left of the send button; when it exists it wins, and the
      // fallback is removed so the button is never rendered twice.
      '.dsh-spe-btn{order:2;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;flex:none}',
      '.dsh-spe-btn-seat{order:0}',
      '[data-composer-card]:has(.dsh-spe-btn-seat) .dsh-spe-btn:not(.dsh-spe-btn-seat){display:none}',
      '.dsh-spe-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
      '.dsh-spe-btn:disabled{opacity:.4;cursor:default}',
      '.dsh-spe-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.dsh-spe-icon path{fill:currentColor}',
      '.dsh-spe-route{margin-left:auto;max-width:45%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;color:var(--dsw-alias-label-secondary)}',
      '.dsh-spe-panel{margin:0 12px 6px;box-sizing:border-box;display:flex;flex-direction:column;gap:8px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:13px}',
      '.dsh-spe-head{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '.dsh-spe-head strong{font-weight:600;color:var(--dsw-alias-label-primary);font-size:13px}',
      '.dsh-spe-label{font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:var(--dsw-alias-label-secondary)}',
      '.dsh-spe-original{margin:0;max-height:4.6em;overflow:auto;padding-left:8px;border-left:2px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1.5;white-space:pre-wrap;word-break:break-word}',
      '.dsh-spe-result{margin:0;white-space:pre-wrap;word-break:break-word;line-height:1.5;max-height:32vh;overflow:auto;font-size:13px}',
      'textarea.dsh-spe-result{width:100%;box-sizing:border-box;min-height:96px;padding:8px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);color:inherit;font:inherit;resize:vertical;outline:none}',
      'textarea.dsh-spe-result:focus{border-color:var(--dsw-alias-brand-primary)}',
      '.dsh-spe-meta{font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary)}',
      '.dsh-spe-legend{word-break:break-word;overflow-wrap:anywhere}',
      '.dsh-spe-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.dsh-spe-act{font:inherit;font-size:12px;line-height:1;padding:6px 12px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;flex:none}',
      '.dsh-spe-act:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}',
      '.dsh-spe-act:disabled{opacity:.45;cursor:default}',
      '.dsh-spe-act:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.dsh-spe-act.dsh-spe-apply{border-color:transparent;background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base)}',
      '.dsh-spe-input{flex:1 1 100%;min-width:0;width:100%;box-sizing:border-box;font:inherit;font-size:13px;padding:8px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);outline:none}',
      '.dsh-spe-qa{display:flex;flex-direction:column;gap:6px}',
      '.dsh-spe-question{font-size:13px;line-height:1.4;font-weight:400;color:var(--dsw-alias-label-primary)}',
      '.dsh-spe-help{font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary)}',
      '.dsh-spe-warn{font-size:12px;line-height:1.45;color:var(--dsw-alias-state-warn-primary)}',
      '.dsh-spe-chips{display:flex;flex-wrap:wrap;gap:6px}',
      '.dsh-spe-suggest{font:inherit;font-size:12px;line-height:1;padding:5px 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);cursor:pointer}',
      '.dsh-spe-suggest:hover{color:var(--dsw-alias-label-primary)}',
      '.dsh-spe-suggest[aria-pressed="true"]{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary)}',
      '.dsh-spe-suggest:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      '.dsh-spe-input:focus{border-color:var(--dsw-alias-brand-primary)}',
      '.dsh-spe-note{font-size:12px;line-height:1.45;color:var(--dsw-alias-state-warn-primary)}',
      '.dsh-spe-error{font-size:12px;line-height:1.45;color:var(--dsw-alias-state-error-primary)}',
      '.dsh-spe-chip{display:inline-flex;align-items:center;gap:8px;margin:0 12px 6px;padding:5px 6px 5px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:12px;align-self:flex-start}',
      '.dsh-spe-chip .dsh-spe-act{padding:4px 10px}',
    ].join('')

    function Style() {
      return h('style', { 'data-spe': '' }, CSS)
    }

    // ------------------------------------------------------------------- text

    /**
     * Read the session input state through the injected selector hook.
     * The hook exists for every Session-scope slot; the guard only protects the
     * seat from a prop-shape change in a future Harness, and the prop shape of a
     * mounted entry never changes, so the hook order stays stable.
     * @param {unknown} useInput - injected selector hook.
     * @returns {any} the input state, or undefined.
     */
    function readInput(useInput) {
      return typeof useInput === 'function' ? useInput(state => state) : undefined
    }

    /** @param {(key: string, params?: Record<string, unknown>) => string} t - translator. */
    function buttonReason(t, view) {
      if (view.unsupported) return t('button.referencesUnsupported')
      if (view.busy) return t('button.busy')
      if (view.empty) return t('button.empty')
      return t('button.tooltip')
    }

    // ----------------------------------------------------------------- button

    function ProbeButton(props) {
      const { store, t, useInput, sessionId, routeOf, seat } = props
      const input = readInput(useInput)
      const draft = input && typeof input.draft === 'string' ? input.draft : ''
      const rev = input && typeof input.draftRev === 'number' ? input.draftRev : 0
      const busy = input !== undefined && BUSY_PHASES.has(input.phase)
      const chips = input !== undefined && Array.isArray(input.occurrences) && input.occurrences.length > 0
      const snapshot = React.useSyncExternalStore(store.subscribe, store.get)
      const running = snapshot.phase === 'running'
      // A build that cannot write reference chips back stops offering them for
      // the rest of the page's session; a chipless draft keeps working.
      const unsupported = snapshot.referencesUnsupported === true && chips
      const view = { busy, empty: draft.trim() === '', unsupported }
      const disabled = unsupported || busy || draft.trim() === '' || running
      const reason = running ? t('panel.running') : buttonReason(t, view)
      return h(React.Fragment, null,
        h(Style),
        h('button', {
          type: 'button',
          className: seat === 'trailing' ? 'dsh-spe-btn dsh-spe-btn-seat' : 'dsh-spe-btn',
          title: reason,
          'aria-label': reason,
          disabled,
          onMouseDown: event => { event.preventDefault() },
          onClick: () => {
            void runAsk(store, {
              text: draft,
              rev,
              sessionId,
              route: routeOf(sessionId),
              references: requestReferences(input),
            })
          },
        },
          h('svg', {
            viewBox: '0 0 16 16',
            width: 15,
            height: 15,
            'aria-hidden': true,
            focusable: 'false',
            className: 'dsh-spe-icon',
          },
            h('path', { d: 'M7 1.4c.52 2.72 2.16 4.36 4.88 4.88C9.16 6.8 7.52 8.44 7 11.16 6.48 8.44 4.84 6.8 2.12 6.28 4.84 5.76 6.48 4.12 7 1.4Z' }),
            h('path', { d: 'M12.55 9.7c.26 1.36 1.1 2.2 2.46 2.46-1.36.26-2.2 1.1-2.46 2.46-.26-1.36-1.1-2.2-2.46-2.46 1.36-.26 2.2-1.1 2.46-2.46Z' }))))
    }

    // ------------------------------------------------------------------ panel

    /** Compare one persisted reference with a live occurrence, optionally by range too. */
    function sameReference(expected, occurrence, withOffsets) {
      if (occurrence === null || typeof occurrence !== 'object') return false
      if (occurrence.source !== expected.source) return false
      if (occurrence.ref !== expected.ref) return false
      if (occurrence.label !== expected.label) return false
      if (occurrence.clipboardText !== expected.clipboardText) return false
      if ((occurrence.appearance === undefined ? null : occurrence.appearance)
        !== (expected.appearance === undefined ? null : expected.appearance)) return false
      if (withOffsets && (occurrence.offset !== expected.offset || occurrence.length !== expected.length)) return false
      return true
    }

    function ProbePanel(props) {
      const { store, t, useInput, inputActions, sessionId, routeOf } = props
      const input = readInput(useInput)
      const snapshot = React.useSyncExternalStore(store.subscribe, store.get)
      const [intent, setIntent] = React.useState('')
      // One pending chip round-trip: what Apply wrote, what the draft was, and
      // what the input state must show on the next tick.
      const pendingApply = React.useRef(null)
      const [applyTick, setApplyTick] = React.useState(0)
      const previousSession = React.useRef(sessionId)
      React.useEffect(() => {
        if (previousSession.current === sessionId) return
        previousSession.current = sessionId
        pendingApply.current = null
        cancelRequest()
        store.set({
          phase: 'idle', source: '', text: '', references: [], meta: null,
          error: null, errorCode: null, applyError: null, chip: store.get().chip,
        })
        setIntent('')
      }, [sessionId, store])
      // The write is verified one tick later: the editor's own state has
      // published by then, and a chip that did not come back must never be
      // left as a silent deletion.
      React.useEffect(() => {
        const pending = pendingApply.current
        if (pending === null) return undefined
        const timer = setTimeout(() => {
          if (pendingApply.current !== pending) return
          pendingApply.current = null
          // An undo, a close or a rewrite since the click already moved the
          // draft on; the round trip this tick was watching no longer applies.
          if (store.get().phase !== 'applied') return
          const occurrences = input !== undefined && Array.isArray(input.occurrences) ? input.occurrences : []
          const exactText = input !== undefined && input.draft === pending.expectedText
          const matched = pending.expected.length === occurrences.length
            && pending.expected.every((reference, index) => sameReference(reference, occurrences[index], exactText))
          if (matched) return
          if (inputActions !== undefined && typeof inputActions.setDraft === 'function') {
            try { inputActions.setDraft(pending.original) } catch { /* the report below covers it */ }
          }
          store.set({
            phase: 'error',
            errorCode: 'reference-lost',
            error: null,
            text: '',
            references: [],
            meta: null,
            applyError: null,
            // Sticky for the page session: the chip round trip is not available
            // here, so reference drafts degrade to "not offered" from now on.
            referencesUnsupported: true,
            chip: null,
          })
        }, 0)
        return () => clearTimeout(timer)
      }, [applyTick, input, inputActions, store])

      const draft = input && typeof input.draft === 'string' ? input.draft : ''
      const rev = input && typeof input.draftRev === 'number' ? input.draftRev : 0
      const busy = input !== undefined && BUSY_PHASES.has(input.phase)
      // Close the question round without touching the draft: abort, then reset.
      const cancelAsk = () => {
        cancelRequest()
        store.set({ phase: 'idle', questions: [], answers: [], askSource: '', text: '', references: [], meta: null, error: null, errorCode: null, applyError: null })
      }

      if (snapshot.phase === 'idle' || snapshot.phase === 'applied') return h(Style)

      // The question round: the draft and its revision are untouched here; the
      // answers live only in the store. A draft change since the questions
      // arrived makes them stale, so the person asks again.
      if (snapshot.phase === 'asking') {
        const askStale = rev !== snapshot.askRev || draft !== snapshot.askSource
        const ready = draft.trim() !== '' && !askStale
        const answersBlock = snapshot.questions.length === 0
          ? h('div', { className: 'dsh-spe-help', role: 'status' }, t('ask.loading'))
          : snapshot.questions.map((item, index) => h('div', { key: index, className: 'dsh-spe-qa' },
            h('div', null,
              h('div', { className: 'dsh-spe-question' }, item.question),
              item.why === '' ? null : h('div', { className: 'dsh-spe-help' }, t('ask.why', { why: item.why })),
              h('input', {
                className: 'dsh-spe-input',
                value: snapshot.answers[index] === undefined ? '' : snapshot.answers[index],
                placeholder: t('ask.answerPlaceholder'),
                'aria-label': item.question,
                onChange: event => {
                  const next = snapshot.answers.slice()
                  next[index] = event.currentTarget.value
                  store.set({ answers: next })
                },
                onKeyDown: event => {
                  if (event.key === 'Escape') { event.stopPropagation(); cancelAsk() }
                },
              }),
              (item.suggestions || []).length === 0 ? null : h('div', { className: 'dsh-spe-chips' },
                item.suggestions.map((text, chip) => {
                  const current = snapshot.answers[index] === undefined ? '' : snapshot.answers[index]
                  const active = current === text
                  return h('button', {
                    key: chip,
                    type: 'button',
                    className: 'dsh-spe-suggest',
                    'aria-pressed': active ? 'true' : 'false',
                    onClick: () => {
                      const next = snapshot.answers.slice()
                      // Clicking the active chip clears the field.
                      if (active) { next[index] = ''; store.set({ answers: next }); return }
                      // Never overwrite typed text on the first click: arm it, and the second click replaces.
                      if (current.trim() !== '' && snapshot.pendingChip !== `${index}:${chip}`) {
                        store.set({ pendingChip: `${index}:${chip}` })
                        return
                      }
                      next[index] = text
                      store.set({ answers: next, pendingChip: null })
                    },
                  }, text)
                })))))
        const send = answers => {
          if (!ready) return
          void runRewrite(store, {
            text: draft,
            rev,
            intent: '',
            sessionId,
            route: routeOf(sessionId),
            references: requestReferences(input),
            ...(answers === undefined ? {} : { answers }),
          })
        }
        return h(React.Fragment, null,
          h(Style),
          h('div', {
            className: 'dsh-spe-panel',
            role: 'group',
            'aria-label': t('panel.title'),
            onKeyDown: event => { if (event.key === 'Escape') { event.stopPropagation(); cancelAsk() } },
          },
            h(Style),
            h('div', { className: 'dsh-spe-head' },
              h('strong', null, t('panel.title')),
              h('span', null, t('ask.heading'))),
            h('div', { className: 'dsh-spe-help' }, t('ask.intro')),
            answersBlock,
            askStale ? h('div', { className: 'dsh-spe-warn', role: 'status' }, t('ask.stale')) : null,
            h('div', { className: 'dsh-spe-row' },
              snapshot.questions.length === 0 ? null : h('button', {
                type: 'button',
                className: 'dsh-spe-act dsh-spe-apply',
                disabled: !ready,
                onClick: () => send(snapshot.answers.map(answer => answer.trim()).filter(answer => answer !== '')),
              }, t('ask.rewriteWithAnswers')),
              h('button', {
                type: 'button',
                className: 'dsh-spe-act',
                disabled: !ready,
                onClick: () => send(undefined),
              }, t('ask.skip')),
              h('button', { type: 'button', className: 'dsh-spe-act', onClick: cancelAsk }, t('panel.close')))))
      }

      const stale = snapshot.phase === 'ready' && (rev !== snapshot.sourceRev || busy)
      // The fallback is "not offered": once the chip round trip has failed this
      // build never applies a reference draft again, while text-only drafts keep
      // working.
      const hasChips = input !== undefined && Array.isArray(input.occurrences) && input.occurrences.length > 0
      const referencesBlocked = snapshot.referencesUnsupported === true && hasChips
      const canApply = snapshot.phase === 'ready' && snapshot.text.trim() !== '' && !stale
        && input !== undefined && !referencesBlocked
      const retryable = snapshot.phase === 'error' || snapshot.phase === 'ready'

      const apply = () => {
        if (!canApply) return
        if (inputActions === undefined || typeof inputActions.setDraft !== 'function') {
          // The runtime has no object write: stop offering reference drafts for
          // the rest of this page session and say why on the button.
          if (snapshot.references.length > 0) {
            store.set({
              referencesUnsupported: true,
              applyError: t('button.referencesUnsupported'),
            })
          }
          return
        }
        const occurrences = input !== undefined && Array.isArray(input.occurrences) ? input.occurrences : []
        const occurrencesById = new Map(occurrences.map(occurrence => [String(occurrence.occurrenceId), occurrence]))
        const original = documentOf(input, inputActions)
        const problems = []
        const located = []
        for (const entry of snapshot.references) {
          const marker = entry !== null && typeof entry === 'object' ? entry.marker : ''
          if (typeof marker !== 'string' || marker === '') {
            problems.push(t('panel.markerMissing', { marker: String(marker) }))
            continue
          }
          const occurrencesOfMarker = countOf(snapshot.text, marker)
          if (occurrencesOfMarker === 0) {
            problems.push(t('panel.markerMissing', { marker }))
            continue
          }
          if (occurrencesOfMarker > 1) {
            problems.push(t('panel.markerDuplicate', { marker }))
            continue
          }
          const occurrence = occurrencesById.get(String(entry.occurrenceId))
          if (occurrence === undefined || typeof occurrence.clipboardText !== 'string' || occurrence.clipboardText === '') {
            problems.push(t('panel.referenceGone', { marker }))
            continue
          }
          located.push({ marker, index: snapshot.text.indexOf(marker), occurrence })
        }
        // Every chip the draft still carries must have come back from the
        // Host; otherwise rebuilding the text would silently drop one.
        if (problems.length === 0) {
          const returned = new Set(snapshot.references.map(entry => String(entry.occurrenceId)))
          if (occurrences.some(occurrence => !returned.has(String(occurrence.occurrenceId)))) {
            problems.push(t('panel.chipsMismatch'))
          }
        }
        if (problems.length > 0) {
          store.set({ applyError: problems.join(' ') })
          return
        }
        located.sort((left, right) => left.index - right.index)
        let cursor = 0
        let text = ''
        const references = []
        for (const item of located) {
          text += snapshot.text.slice(cursor, item.index)
          const clipboardText = item.occurrence.clipboardText
          references.push({
            source: item.occurrence.source,
            ref: item.occurrence.ref,
            offset: text.length,
            length: clipboardText.length,
            label: item.occurrence.label,
            clipboardText,
            ...(item.occurrence.appearance === undefined ? {} : { appearance: item.occurrence.appearance }),
          })
          text += clipboardText
          cursor = item.index + item.marker.length
        }
        text += snapshot.text.slice(cursor)
        const applied = { text, references }
        if (references.length > 0) {
          pendingApply.current = { expected: references, expectedText: text, original }
        }
        store.set({
          phase: 'applied',
          applyError: null,
          chip: { kind: 'undo', baseline: applied, target: original },
        })
        try {
          inputActions.setDraft(applied)
        } catch {
          // The write never landed: drop the chip and say so, rather than leave
          // an applied state the composer does not show.
          pendingApply.current = null
          store.set({
            phase: 'error',
            errorCode: 'apply-failed',
            error: null,
            text: '',
            references: [],
            meta: null,
            applyError: null,
            chip: null,
          })
          return
        }
        if (references.length > 0) setApplyTick(tick => tick + 1)
      }
      const cancel = () => {
        pendingApply.current = null
        cancelRequest()
        store.set({
          phase: 'idle', text: '', references: [], meta: null,
          error: null, errorCode: null, applyError: null,
        })
      }
      const rewrite = () => {
        if (draft.trim() === '') return
        pendingApply.current = null
        void runRewrite(store, {
          text: draft,
          rev,
          intent,
          sessionId,
          route: routeOf(sessionId),
          references: requestReferences(input),
        })
      }
      const refine = rewrite
      const retry = rewrite
      const close = () => {
        pendingApply.current = null
        store.set({
          phase: 'idle', text: '', references: [], meta: null,
          error: null, errorCode: null, applyError: null,
        })
      }

      const head = h('div', { className: 'dsh-spe-head' },
        h('strong', null, t('panel.title')),
        h('span', null, snapshot.phase === 'running'
          ? t('panel.running')
          : snapshot.phase === 'ready' ? t('panel.review') : snapshot.errorCode !== null ? t('panel.error') : ''),
        snapshot.route === null
          ? null
          : h('span', { className: 'dsh-spe-route', title: `${snapshot.route.provider} · ${snapshot.route.model}` },
            `${snapshot.route.provider} · ${snapshot.route.model}`))
      const original = snapshot.source.trim() === '' ? null : h('div', null,
        h('div', { className: 'dsh-spe-label' }, t('panel.draft')),
        h('pre', { className: 'dsh-spe-original' }, snapshot.source))
      let body
      if (snapshot.phase === 'running') {
        body = h('div', null,
          h('div', { className: 'dsh-spe-label' }, t('panel.result')),
          h('pre', { className: 'dsh-spe-result' }, snapshot.text === '' ? '…' : snapshot.text))
      } else if (snapshot.phase === 'ready') {
        const meta = snapshot.meta
        // `Read as:` is the classification of the draft; `I assumed:` is the
        // reading the model chose when its confidence was low.
        const labelLine = meta !== null && meta.label !== null
          ? h('div', { className: 'dsh-spe-meta' }, t('panel.readAs', { label: meta.label }))
          : null
        const assumedLine = meta !== null && meta.confidence === 'low'
          && typeof meta.reading === 'string' && meta.reading !== ''
          ? h('div', { className: 'dsh-spe-note' }, t('panel.assumed', { reading: meta.reading }))
          : null
        // A marker is machine data: the legend is the only place the person can
        // see which chip each ⟦refN⟧ stands for. It is display-only; Apply still
        // reads the literal markers out of the editable text.
        const liveOccurrences = input !== undefined && Array.isArray(input.occurrences) ? input.occurrences : []
        const liveById = new Map(liveOccurrences.map(occurrence => [String(occurrence.occurrenceId), occurrence]))
        const legendEntries = snapshot.references.map(entry => {
          const occurrence = liveById.get(String(entry.occurrenceId))
          let label = null
          if (occurrence !== undefined) {
            if (typeof occurrence.label === 'string' && occurrence.label !== '') label = occurrence.label
            else if (typeof occurrence.clipboardText === 'string' && occurrence.clipboardText !== '') label = occurrence.clipboardText
          }
          return label === null ? entry.marker : t('panel.legendEntry', { marker: entry.marker, label })
        })
        const legend = legendEntries.length === 0
          ? null
          : h('div', { className: 'dsh-spe-meta dsh-spe-legend' },
            t('panel.legend', { entries: legendEntries.join(' · ') }))
        body = h('div', null,
          h('div', { className: 'dsh-spe-label' }, t('panel.result')),
          labelLine,
          assumedLine,
          h('textarea', {
            className: 'dsh-spe-result',
            value: snapshot.text,
            spellCheck: false,
            'aria-label': t('panel.result'),
            onChange: event => { store.set({ text: event.currentTarget.value, applyError: null }) },
            onKeyDown: event => {
              if (event.key === 'Escape') { event.stopPropagation(); cancel() }
            },
          }),
          legend)
      } else {
        const message = EMPTY_RESULT_CODES.has(snapshot.errorCode)
          ? t('panel.emptyResult')
          : snapshot.errorCode === 'reference-lost' ? t('panel.chipsLost')
            // Checked before `error`: a refusal with no host message has error null.
            : snapshot.errorCode === 'http-refused' ? `${t('panel.rejected')} (${snapshot.errorStatus})`
              : snapshot.error !== null ? snapshot.error : t('panel.error')
        // A provider that demands the Session header and did not get one means the
        // Host half is older than this client build: only a DSH restart reloads it.
        const hostOlder = typeof snapshot.error === 'string' && /MissingSessionID|x-opencode-session/u.test(snapshot.error)
        body = h('div', null,
          h('div', { className: 'dsh-spe-error', role: 'alert' }, message),
          hostOlder ? h('div', { className: 'dsh-spe-note' }, t('panel.hostOlder')) : null)
      }
      const applyNote = snapshot.applyError !== null
        ? h('div', { className: 'dsh-spe-error', role: 'alert' }, snapshot.applyError)
        : null
      const staleNote = stale ? h('div', { className: 'dsh-spe-note', role: 'status' }, t('panel.stale')) : null
      const intentRow = retryable ? h('div', { className: 'dsh-spe-row' },
        h('input', {
          className: 'dsh-spe-input',
          value: intent,
          placeholder: t('panel.intentPlaceholder'),
          'aria-label': t('panel.intentLabel'),
          onChange: event => { setIntent(event.currentTarget.value) },
          onKeyDown: event => {
            if (event.key === 'Enter') { event.preventDefault(); refine() }
            if (event.key === 'Escape') { event.stopPropagation(); cancel() }
          },
        }),
        h('button', { type: 'button', className: 'dsh-spe-act', disabled: draft.trim() === '', onClick: refine }, t('panel.refine'))) : null
      let actions
      if (snapshot.phase === 'running') {
        actions = h('div', { className: 'dsh-spe-row' },
          h('button', { type: 'button', className: 'dsh-spe-act', onClick: cancel }, t('panel.cancel')))
      } else {
        actions = h('div', { className: 'dsh-spe-row' },
          snapshot.phase === 'ready'
            ? h('button', {
              type: 'button',
              className: 'dsh-spe-act dsh-spe-apply',
              disabled: !canApply,
              title: referencesBlocked ? t('button.referencesUnsupported') : undefined,
              onClick: apply,
            }, t('panel.apply'))
            : null,
          h('button', { type: 'button', className: 'dsh-spe-act', onClick: snapshot.phase === 'ready' ? close : cancel }, t('panel.close')),
          retryable && snapshot.phase === 'error'
            ? h('button', { type: 'button', className: 'dsh-spe-act', disabled: draft.trim() === '', onClick: retry }, t('panel.retry'))
            : null)
      }
      return h(React.Fragment, null,
        h(Style),
        h('div', {
          className: 'dsh-spe-panel',
          role: 'group',
          'aria-label': t('panel.title'),
          onKeyDown: event => { if (event.key === 'Escape') { event.stopPropagation(); cancel() } },
        },
          h(Style),
          head,
          original,
          body,
          applyNote,
          staleNote,
          intentRow,
          actions))
    }

    // ------------------------------------------------------------------- chip

    function UndoChip(props) {
      const { store, t, useInput, inputActions } = props
      const input = readInput(useInput)
      const snapshot = React.useSyncExternalStore(store.subscribe, store.get)
      const chip = snapshot.chip
      const draft = input !== undefined && typeof input.draft === 'string' ? input.draft : ''
      // The chip is addressed to one exact draft. Ownership is decided here and
      // the state is cleared in an effect, so render stays pure: a chip that is
      // no longer owned is dropped from state, not merely hidden.
      const owned = input !== undefined && draft.trim() !== ''
        && (draft.trim() === chip?.baseline.text.trim() || draft.trim() === chip?.target.text.trim())
      React.useEffect(() => {
        if (chip === null) return
        if (!owned) store.set({ chip: null })
      }, [chip, owned, store])
      if (chip === null || !owned) return h(Style)
      // Snapshots are semantic documents now, so the baseline text (chips
      // expanded) is exactly what the editor shows after the write.
      const clean = draft.trim() === chip.baseline.text.trim()
      const undo = chip.kind === 'undo'
      const act = () => {
        if (!clean) return
        if (inputActions === undefined || typeof inputActions.setDraft !== 'function') return
        const next = { kind: undo ? 'redo' : 'undo', baseline: chip.target, target: chip.baseline }
        store.set({ chip: next, phase: 'idle' })
        // The object form restores the reference chips, not just their text.
        inputActions.setDraft(chip.target)
      }
      const dismiss = () => { store.set({ chip: null }) }
      return h(React.Fragment, null,
        h(Style),
        h('div', { className: 'dsh-spe-chip' },
          h('span', null, undo ? t('chip.enhanced') : t('chip.undone')),
          h('button', {
            type: 'button',
            className: 'dsh-spe-act',
            disabled: !clean,
            title: clean ? undefined : t('chip.stale'),
            onClick: act,
          }, undo ? t('chip.undo') : t('chip.redo')),
          h('button', {
            type: 'button',
            className: 'dsh-spe-act',
            'aria-label': t('chip.dismiss'),
            title: t('chip.dismiss'),
            onClick: dismiss,
          }, '×')))
    }

    // -------------------------------------------------------------- activation

    /**
     * The model pin a saved config carries. A provider and a model are only ever
     * meaningful as a pair: the Host resolves a pin only when both are set, so a
     * half-filled pair reads as "no pin" there and must read the same here.
     * @param {{ provider?: unknown, model?: unknown } | null | undefined} config - the saved values.
     * @returns {{ provider: string, model: string } | null} the pin, or null for "Same as this chat".
     */
    function pinFromConfig(config) {
      const provider = config && typeof config.provider === 'string' ? config.provider.trim() : ''
      const model = config && typeof config.model === 'string' ? config.model.trim() : ''
      if (provider === '' || model === '') return null
      return { provider, model }
    }

    /**
     * What a picker choice writes. "Same as this chat" writes both fields empty;
     * a model writes both. Never one without the other.
     * @param {{ provider: string, model: string } | null} pin - the chosen pin, or null.
     * @returns {{ provider: string, model: string }} the two values to save.
     */
    function pinPayload(pin) {
      return pin === null ? { provider: '', model: '' } : { provider: pin.provider, model: pin.model }
    }

    /**
     * Build the picker's options from the live catalog. The first option is always
     * "Same as this chat" and is selected when no pin is saved. A saved pin missing
     * from the catalog is kept, flagged, and selected, so the choice is never hidden.
     * @param {{ groups?: { id: string, name: string, models?: { id: string, name?: string }[] }[] } | null | undefined} catalog - the model catalog.
     * @param {{ provider: string, model: string } | null} saved - the saved pin, or null.
     * @returns {{ value: string, kind: 'inherit' | 'model' | 'missing', name: string, pin: { provider: string, model: string } | null, selected: boolean, missing: boolean }[]}
     */
    function buildPickerOptions(catalog, saved) {
      // Only providers that can route right now; a provider in `failures` is never offered.
      const routable = catalog && Array.isArray(catalog.routableProviders) ? new Set(catalog.routableProviders) : new Set()
      const groups = catalog && Array.isArray(catalog.groups)
        ? catalog.groups.filter(group => routable.has(group.id))
        : []
      const options = [{ value: 'inherit', kind: 'inherit', name: '', pin: null, selected: saved === null, missing: false }]
      let found = false
      for (const group of groups) {
        for (const model of Array.isArray(group.models) ? group.models : []) {
          const pin = { provider: group.id, model: model.id }
          const selected = saved !== null && saved.provider === pin.provider && saved.model === pin.model
          if (selected) found = true
          options.push({
            value: group.id + '/' + model.id,
            kind: 'model',
            name: (model.name || model.id) + ' · ' + (group.name || group.id),
            pin,
            selected,
            missing: false,
          })
        }
      }
      if (saved !== null && !found) {
        options.push({
          value: saved.provider + '/' + saved.model,
          kind: 'missing',
          name: saved.model + ' · ' + saved.provider,
          pin: saved,
          selected: true,
          missing: true,
        })
      }
      return options
    }

    /**
     * The plugin's own configuration page. The live catalog is not reachable from a
     * plugin client through a public API, so this page takes the provider and the
     * model as text. Both are saved together or not at all: a half pin is no pin.
     * @param {{ t: (key: string) => string, form?: { state: { value?: any }, mutate: any } }} props - the page props.
     */
    function ModelFields(props) {
      const { t, form, catalogOf } = props
      const [catalog, setCatalog] = React.useState({ status: 'loading', value: null, reason: '' })
      React.useEffect(() => {
        let live = true
        Promise.resolve()
          .then(() => catalogOf())
          .then(response => {
            if (!live) return
            if (response && response.ok) setCatalog({ status: 'ready', value: response.value, reason: '' })
            else setCatalog({ status: 'failed', value: null, reason: response && response.error ? response.error.code + ': ' + response.error.message : '' })
          })
          .catch(error => { if (live) setCatalog({ status: 'failed', value: null, reason: String(error && error.message ? error.message : error) }) })
        return () => { live = false }
      }, [catalogOf])
      // Read saved values only once the Host has accepted them: while loading they are undefined.
      const saved = form && form.state && form.state.status === 'ready' ? pinFromConfig(form.state.value) : null
      const [provider, setProvider] = React.useState(saved ? saved.provider : '')
      const [model, setModel] = React.useState(saved ? saved.model : '')
      const save = () => {
        if (form === undefined) return
        const pin = provider.trim() === '' || model.trim() === ''
          ? null
          : { provider: provider.trim(), model: model.trim() }
        void form.mutate(pinPayload(pin))
      }
      if (catalog.status === 'loading') return h('div', { className: 'dsh-spe-help' }, t('model.loading'))
      if (catalog.status === 'ready') {
        const options = buildPickerOptions(catalog.value, saved)
        const label = option => option.kind === 'inherit' ? t('model.inherit')
          : option.kind === 'missing' ? t('model.missing', { name: option.name }) : option.name
        const selectedValue = (options.find(option => option.selected) || options[0]).value
        const choose = value => {
          const option = options.find(entry => entry.value === value)
          if (option === undefined || form === undefined) return
          void form.mutate(pinPayload(option.pin))
        }
        return h('div', { className: 'dsh-spe-qa' },
          h('label', { className: 'dsh-spe-question' }, t('model.modelLabel')),
          h('select', { className: 'dsh-spe-input', value: selectedValue,
            onChange: event => { choose(event.currentTarget.value) } },
          options.map(option => h('option', { key: option.value, value: option.value }, label(option)))),
          h('div', { className: 'dsh-spe-help' }, t('model.hint')),
          h('div', { className: 'dsh-spe-help' }, t('model.restartNote')))
      }
      return h('div', { className: 'dsh-spe-qa' },
        h('div', { className: 'dsh-spe-help' }, catalog.reason ? t('model.failed') + ' (' + catalog.reason + ')' : t('model.failed')),
        h('div', { className: 'dsh-spe-help' }, t('model.hint')),
        h('input', { className: 'dsh-spe-input', placeholder: t('model.providerLabel'), value: provider,
          'aria-label': t('model.providerLabel'), onChange: event => { setProvider(event.currentTarget.value) } }),
        h('input', { className: 'dsh-spe-input', placeholder: t('model.modelLabel'), value: model,
          'aria-label': t('model.modelLabel'), onChange: event => { setModel(event.currentTarget.value) } }),
        h('button', { type: 'button', className: 'dsh-spe-act dsh-spe-apply', onClick: save }, t('panel.apply')),
        h('div', { className: 'dsh-spe-help' }, t('model.restartNote')))
    }

    /** Build a translator over the Client locale service with an English fallback. */
    function makeTranslator(ctx) {
      let translate = (key, params) => fill(DICTS.en[key] || key, params)
      try {
        const locale = ctx.locale
        if (locale && typeof locale.register === 'function') {
          for (const [id, dict] of Object.entries(DICTS)) {
            try {
              ctx.effect(() => {
                try {
                  return locale.register(NS, id, dict)
                } catch {
                  // An unknown locale id is not fatal: English covers the fallback.
                  return undefined
                }
              })
            } catch { /* keep the fallback */ }
          }
        }
        if (locale && typeof locale.bind === 'function') {
          const bound = locale.bind(NS)
          translate = (key, params) => {
            try {
              const value = bound(key, params)
              return typeof value === 'string' && value !== key
                ? fill(value, params)
                : fill(DICTS.en[key] || key, params)
            } catch {
              return fill(DICTS.en[key] || key, params)
            }
          }
        }
      } catch { /* keep the fallback */ }
      return translate
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote.session'],
      apply(ctx) {
        const store = createStore()
        const t = makeTranslator(ctx)
        const sessions = typeof ctx.get === 'function' ? ctx.get('sessions') : undefined
        /**
         * Read the route this Session is currently using — the same selection the
         * composer's model control shows. `next` is the route the next model step
         * will use; `lastUsed` covers a Session that has not recorded `next` yet.
         * @param {unknown} sessionId - the slot's Session id.
         * @returns {{ provider: string, model: string, reasoningEffort?: string } | null} the route, or null.
         */
        const routeOf = sessionId => {
          try {
            const binding = sessions === undefined || sessions === null ? undefined : sessions.binding(sessionId)
            const projections = binding === undefined ? undefined : binding.session.projections
            const face = projections === undefined ? undefined : projections.faceOf('modelSelection')
            const projection = face === undefined ? undefined : face.getSnapshot()
            const selection = projection === undefined || projection === null
              ? undefined
              : (projection.next !== null && projection.next !== undefined ? projection.next : projection.lastUsed)
            if (selection === undefined || selection === null) return null
            if (typeof selection.provider !== 'string' || typeof selection.model !== 'string') return null
            return {
              provider: selection.provider,
              model: selection.model,
              ...(typeof selection.reasoningEffort === 'string' ? { reasoningEffort: selection.reasoningEffort } : {}),
            }
          } catch {
            // A Session without a live binding falls back to the Host's own default route.
            return null
          }
        }
        // Preferred: the composer's own trailing seat, immediately left of Send.
        ctx.slots.inject('conversation.input.trailing', () => ctx.slots.register({
          name: 'conversation.input.trailing',
          id: 'dsh-socratic-prompt-enhance',
          order: 5,
        }, props => h(ProbeButton, Object.assign({}, props, { store, t, routeOf, seat: 'trailing' }))))
        // The plugin's own configuration page, keyed by its row id. Field values come
        // from the Host form; the catalog comes from the shared model directory.
        ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
          name: 'plugins.row.config',
          id: 'dsh-socratic-prompt-enhance#dsh-socratic-prompt-enhance',
          key: 'dsh-socratic-prompt-enhance#dsh-socratic-prompt-enhance',
        }, props => props.view === 'page' ? h(ModelFields, { t, form: props.form, catalogOf: () => ctx.remote.session.modelCatalog() }) : null))
        // Fallback for a Harness that predates that seat: the right-hand group.
        // CSS hides this one whenever the trailing seat rendered.
        ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
          name: 'conversation.input.right',
          id: 'dsh-socratic-prompt-enhance',
          order: 5,
        }, props => h(ProbeButton, Object.assign({}, props, { store, t, routeOf, seat: 'right' }))))
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock',
          id: 'dsh-socratic-prompt-enhance-panel',
          order: 40,
        }, props => h(ProbePanel, Object.assign({}, props, { store, t, routeOf }))))
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock',
          id: 'dsh-socratic-prompt-enhance-undo',
          order: 41,
        }, props => h(UndoChip, Object.assign({}, props, { store, t }))))
      },
    }
  },
})
