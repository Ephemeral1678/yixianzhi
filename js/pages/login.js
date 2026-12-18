  renderStatusbar();

  const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

  function agreeOk() {
    if (!$("#agreeChk").checked) { toast("请先勾选并同意底部协议"); return false; }
    return true;
  }

  async function api(path, body) {
    let r;
    try {
      r = await AppAPI.request(path, {
        method: "POST",
        /* X-Sid：把匿名会话号带给后端，login_success 埋点能绑定 会话↔邮箱（看板归因用） */
        headers: { "Content-Type": "application/json", "X-Sid": Track.sid() },
        body: JSON.stringify(body),
      });
    } catch {
      const e = new Error("网络异常，请稍后再试"); e.offline = true; throw e;
    }
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || "请求失败，请稍后再试");
    return data;
  }

  function refreshLoginBtn() {
    $("#btnLogin").disabled = !(isEmail($("#email").value.trim()) && /^\d{6}$/.test($("#code").value.trim()));
  }
  $("#email").addEventListener("input", refreshLoginBtn);
  $("#code").addEventListener("input", refreshLoginBtn);

  /* 获取验证码：60s 倒计时防连点 */
  let cd = 0, cdTimer;
  function startCd() {
    cd = 60;
    $("#btnSend").disabled = true;
    cdTimer = setInterval(() => {
      cd--;
      $("#btnSend").textContent = cd > 0 ? `${cd}s 后重发` : "获取验证码";
      if (cd <= 0) { clearInterval(cdTimer); $("#btnSend").disabled = false; }
    }, 1000);
  }

  $("#btnSend").addEventListener("click", async () => {
    if (cd > 0) return;
    if (!agreeOk()) return;
    const email = $("#email").value.trim();
    if (!isEmail(email)) { toast("请先输入正确的邮箱地址"); return; }
    try {
      await api("/api/auth/send-code", { email });
      startCd();
      savedToast("验证码已发送到邮箱");
    } catch (e) {
      toast(e.message);
    }
  });

  /* 登录（未注册自动创建账号） */
  $("#btnLogin").addEventListener("click", async () => {
    if (!agreeOk()) return;
    const email = $("#email").value.trim().toLowerCase();
    const code = $("#code").value.trim();
    const btn = $("#btnLogin");
    btn.disabled = true; btn.textContent = "登录中…";
    try {
      const data = await api("/api/auth/login", { email, code });
      await LocalState.activate(email, data.token, data.generation);
      /* 拉回该账号云端的轻量资料（换设备/清缓存后找回档案/收藏/衣橱选择） */
      await pullLightState();
      savedToast("登录成功");
      setTimeout(() => {
        AppNav.replace(Store.get().onboarded ? "home.html" : "onboarding.html");
      }, 500);
    } catch (e) {
      btn.textContent = "登录";
      refreshLoginBtn();
      toast(e.message);
    }
  });

  /* 已登录用户重新打开应用时，自动校验本机保存的会话并直接进入。 */
  function setLoginBusy(busy) {
    const email = $("#email"), code = $("#code"), send = $("#btnSend"), login = $("#btnLogin");
    email.disabled = busy; code.disabled = busy;
    send.disabled = busy || cd > 0;
    if (busy) login.disabled = true; else refreshLoginBtn();
  }
  async function restoreSession() {
    const acc = Store.get().account || {};
    if (!acc.email || !acc.token) return;
    const tip = document.querySelector(".login-tip");
    const previous = tip ? tip.textContent : "";
    if (tip) tip.textContent = "正在恢复登录…";
    setLoginBusy(true);
    try {
      const r = await AppAPI.request("/api/auth/session", { method: "GET", signal: AbortSignal.timeout(8000) });
      const data = await r.json().catch(() => ({}));
      if (r.ok && data.email === acc.email && acc.token) {
        await pullLightState().catch(() => {});
        AppNav.replace(Store.get().onboarded ? "home.html" : "onboarding.html");
        return;
      }
      if (r.status === 401) {
        Store.set({ account: { ...(Store.get().account || {}), token: "" } });
        await LocalState.flush().catch(() => {});
      }
    } catch { /* 网络异常时保留本机会话，停留在登录页 */ }
    if (tip) tip.textContent = previous;
    setLoginBusy(false);
  }
  restoreSession();
