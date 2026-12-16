(() => {
  const chatSelector = '[aria-label="Chat messages" i], [role="log"]';
  const controlSelector = 'button, [role="button"], [aria-haspopup]';
  const speakerClass = "browser-voice-muse-speaker";
  const reactNames = /^(react|react to message|add reaction)$/i;
  const moreNames = /^(more|more options|message options|more actions)$/i;
  const svgNamespace = "http://www.w3.org/2000/svg";

  function controlName(control) {
    const label = control.getAttribute("aria-labelledby")?.split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent).join(" ").trim();
    const icon = control.querySelector("svg[aria-label], svg title");
    return (label || control.getAttribute("aria-label") || control.title
      || icon?.getAttribute("aria-label") || icon?.textContent || control.textContent || "")
      .replace(/\s+/g, " ").trim();
  }

  function replyActions(element) {
    const actions = { react: [], more: [] };
    for (const control of element.querySelectorAll(controlSelector)) {
      const name = controlName(control);
      if (reactNames.test(name)) actions.react.push(control);
      else if (moreNames.test(name)) actions.more.push(control);
    }
    return actions;
  }

  function replyText(reply) {
    const copy = reply.cloneNode(true);
    copy.querySelectorAll(
      'button, [role="button"], [role="menu"], [role="tooltip"], [aria-hidden="true"], [hidden], pre, time, script, style',
    ).forEach((element) => element.remove());
    copy.querySelectorAll("br").forEach((element) => element.replaceWith("\n"));
    copy.querySelectorAll("div, p, li, blockquote, h1, h2, h3, h4, h5, h6").forEach((element) => {
      element.after("\n");
    });
    return copy.textContent.split("\n").map((line) => line.trim()).join("\n")
      .replace(/\n{3,}/g, "\n\n").trim();
  }

  function speakerIcon() {
    const icon = document.createElementNS(svgNamespace, "svg");
    icon.setAttribute("viewBox", "0 0 24 24");
    icon.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svgNamespace, "path");
    path.setAttribute("d", "M11 5 6 9H3v6h3l5 4V5Zm4 4a4 4 0 0 1 0 6m3-8a7 7 0 0 1 0 10");
    icon.append(path);
    return icon;
  }

  function addSpeaker(chat, react) {
    let actionRow;
    let more;

    // Muse places React on assistant replies. Use its nearest shared row
    // with More options so each speaker belongs to just one message.
    for (let element = react.parentElement; element && element !== chat; element = element.parentElement) {
      const actions = replyActions(element);
      if (actions.react.length > 1 || actions.more.length > 1) return;
      if (actions.react.length === 1 && actions.more.length === 1) {
        actionRow = element;
        more = actions.more[0];
        break;
      }
    }
    if (!actionRow || actionRow.querySelector(`.${speakerClass}`)) return;

    let reply = actionRow;
    while (reply && reply !== chat) {
      const actions = replyActions(reply);
      if (actions.react.length !== 1 || actions.more.length !== 1) return;
      const text = replyText(reply);
      if (/^You:\s/i.test(text)) return;
      if (text) break;
      reply = reply.parentElement;
    }
    if (!reply || reply === chat || reply.matches('[aria-busy="true"]')) return;

    const button = document.createElement("button");
    button.type = "button";
    button.className = speakerClass;
    button.title = "Read reply aloud";
    button.setAttribute("aria-label", "Read reply aloud");
    button.append(speakerIcon());
    button.addEventListener("click", async (event) => {
      if (!event.isTrusted) return;
      event.preventDefault();
      event.stopPropagation();
      const text = replyText(reply);
      if (!text) return;

      button.disabled = true;
      try {
        const result = await chrome.runtime.sendMessage({ target: "reader", type: "read-reply", text });
        if (!result?.ok) throw new Error("Open Browser Voice TTS to check playback.");
        button.title = "Read reply aloud";
      } catch {
        button.title = "Open Browser Voice TTS to check playback.";
      } finally {
        button.disabled = false;
      }
    });

    let anchor = more;
    while (anchor.parentElement !== actionRow) anchor = anchor.parentElement;
    reply.classList.add("browser-voice-muse-reply");
    anchor.after(button);
  }

  function refresh() {
    for (const control of document.querySelectorAll(controlSelector)) {
      if (reactNames.test(controlName(control))) {
        addSpeaker(control.closest(chatSelector) || document.body, control);
      }
    }
  }

  let frame = 0;
  function scheduleRefresh() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      refresh();
    });
  }

  // Let Chrome open its own selection menu when the user has highlighted
  // text. An ordinary right-click still reaches Muse's message menu.
  window.addEventListener("contextmenu", (event) => {
    if (!event.isTrusted) return;
    const selection = window.getSelection();
    if (selection?.rangeCount && selection.toString().trim()
        && selection.getRangeAt(0).intersectsNode(event.target)) {
      event.stopImmediatePropagation();
    }
  }, true);

  function initialize() {
    new MutationObserver(scheduleRefresh).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-label", "aria-labelledby", "aria-busy", "role", "title"],
    });
    document.body.addEventListener("pointerover", scheduleRefresh, { passive: true });
    refresh();
  }

  if (document.body) initialize();
  else document.addEventListener("DOMContentLoaded", initialize, { once: true });
})();
