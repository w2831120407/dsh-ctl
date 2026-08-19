// @local/dsh-ctl browser half.
//
// Registers two first-level settings sections:
//   - "系统控制"  : 重启 / 关闭 dsh web 按钮
//   - "小鱼干补给": 输入数字给鲸鱼娘增加小鱼干
//
// Client<->host communication goes through the same-origin JSON endpoints the
// host half serves (/api/dsh-ctl/*).
window.__ModuleLoader__.load({
  id: "@local/dsh-ctl",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    let react = require("react");
    let react_jsx_runtime = require("react/jsx-runtime");

    const inject = ["slots"];

    function dshFetch(path, body) {
      return fetch(path, body === undefined ? {} : {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      }).then((r) => r.json()).then((v) => (v && typeof v === "object" ? v : {}));
    }

    const rowStyle = {
      display: "flex",
      flexWrap: "wrap",
      gap: 8,
      alignItems: "center",
      border: "1px solid var(--color-card-border, #ddd)",
      borderRadius: 8,
      padding: "10px 12px",
      margin: "12px 0"
    };

    function WebControlSection() {
      const [arm, setArm] = (0, react.useState)("");
      const [busy, setBusy] = (0, react.useState)("");
      const [msg, setMsg] = (0, react.useState)("");
      (0, react.useEffect)(() => {
        if (!arm) return;
        const timer = window.setTimeout(() => setArm(""), 4000);
        return () => window.clearTimeout(timer);
      }, [arm]);
      const act = async (mode, label) => {
        if (arm !== mode) {
          setArm(mode);
          setMsg("再次点击「" + label + "」确认执行");
          return;
        }
        setArm("");
        setBusy(mode);
        setMsg("");
        const r = await dshFetch(mode === "restart" ? "/api/dsh-ctl/restart" : "/api/dsh-ctl/shutdown", {});
        setBusy("");
        setMsg(r && r.ok ? label + " 已触发，Web 即将断开…" : "操作失败：" + (r.error || "未知"));
      };
      const btn = (danger, disabled) => ({
        padding: "8px 18px",
        borderRadius: 8,
        border: "1px solid " + (danger ? "#d64545" : "#888"),
        background: danger ? "#d64545" : "transparent",
        color: danger ? "#fff" : "inherit",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.5 : 1,
        fontWeight: 600
      });
      return (0, react.createElement)("div", null,
        (0, react.createElement)("h3", { style: { margin: "0 0 8px" } }, "Web 服务控制"),
        (0, react.createElement)("p", { style: { margin: "0 0 4px", opacity: 0.8 } },
          "重启或关闭 DeepSeek Harness 的 Web 服务（即 dsh 主进程），操作会断开当前页面连接。"),
        (0, react.createElement)("div", { style: { display: "flex", gap: 12, marginTop: 16 } },
          (0, react.createElement)("button", {
            onClick: () => act("restart", "重启"),
            disabled: busy !== "",
            style: btn(arm === "restart", busy !== "")
          }, arm === "restart" ? "确认重启？" : (busy === "restart" ? "重启中…" : "重启")),
          (0, react.createElement)("button", {
            onClick: () => act("shutdown", "关闭"),
            disabled: busy !== "",
            style: btn(arm === "shutdown", busy !== "")
          }, arm === "shutdown" ? "确认关闭？" : (busy === "shutdown" ? "关闭中…" : "关闭"))
        ),
        msg ? (0, react.createElement)("p", { style: { marginTop: 12, opacity: 0.85 } }, msg) : null
      );
    }

    function TreatTopupSection() {
      const [stocked, setStocked] = (0, react.useState)(null);
      const [count, setCount] = (0, react.useState)(1);
      const [busy, setBusy] = (0, react.useState)(false);
      const [note, setNote] = (0, react.useState)("");
      (0, react.useEffect)(() => {
        let alive = true;
        fetch("/api/pet/state").then((r) => r.json()).then((s) => {
          if (alive && s && s.treats) setStocked(s.treats.stocked);
        }).catch(() => {});
        return () => { alive = false; };
      }, []);
      const add = async () => {
        const n = Math.floor(Number(count));
        if (!Number.isFinite(n) || n <= 0) { setNote("请输入大于 0 的整数"); return; }
        setBusy(true);
        setNote("");
        const r = await dshFetch("/api/dsh-ctl/add-treats", { count: n });
        setBusy(false);
        if (r && r.ok) {
          setStocked(r.stocked);
          setNote("已增加 " + n + " 条小鱼干，当前 " + r.stocked + "/" + r.max);
        } else {
          setNote("增加失败：" + (r.error || "未知"));
        }
      };
      return (0, react.createElement)("div", { style: rowStyle },
        (0, react.createElement)("span", { style: { fontWeight: 600 } }, "小鱼干补给"),
        (0, react.createElement)("span", null, stocked === null ? "库存查询中…" : "当前库存：" + stocked + " 条"),
        (0, react.createElement)("input", {
          type: "number",
          min: 1,
          value: count,
          disabled: busy,
          onChange: (e) => setCount(e.target.value),
          style: { width: 80, padding: "4px 6px", borderRadius: 6, border: "1px solid #ccc" }
        }),
        (0, react.createElement)("button", {
          onClick: add,
          disabled: busy,
          style: { padding: "4px 14px", borderRadius: 6, cursor: busy ? "not-allowed" : "pointer" }
        }, busy ? "增加中…" : "增加"),
        note ? (0, react.createElement)("span", { style: { width: "100%", opacity: 0.85 } }, note) : null
      );
    }

    function apply(ctx) {
      if (!ctx.slots) return;
      const section = (id, label, Component) => ctx.slots.inject(
        "settings.section",
        () => ctx.slots.register(
          { name: "settings.section", id, label: () => label },
          () => (0, react.createElement)(Component),
        ),
      );
      section("dsh-ctl", "系统控制", WebControlSection);
      section("dsh-ctl-treats", "小鱼干补给", TreatTopupSection);
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  }
});
