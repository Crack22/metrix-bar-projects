from pathlib import Path
ROOT = Path(__file__).resolve().parent
source = (ROOT/'original.bar').read_text()

def replace(old, new):
    global source
    assert source.count(old) == 1, old
    source = source.replace(old, new)

replace('version="2.1.2" id="system-monitor"', 'version="2.1.2+local.1" id="system-monitor"')
replace('const readingErrors = new Set(), runningActions = new Set();', '''// A missing SMC fan key is an unavailable optional measurement, not a zero-RPM fan.
    // Keep all other sensor, permission, timeout and core sampling failures visible.
    const unavailableReadings = new Set();
    const OPTIONAL_FAN_NOTICE = {
      "en": "Fan speed unavailable: the system does not provide the SMC fan key.",
      "zh-Hans": "风扇读数不可用：系统未提供 SMC 风扇键。",
      "zh-Hant": "風扇讀數無法使用：系統未提供 SMC 風扇鍵。",
      "ja": "ファン速度は取得できません（SMC ファンキー未提供）。",
      "ko": "팬 속도를 읽을 수 없습니다(SMC 팬 키 미제공)."
    };
    const optionalFanNotice = OPTIONAL_FAN_NOTICE[language()] || OPTIONAL_FAN_NOTICE.en;
    const readingErrors = new Set(), runningActions = new Set();''')
replace('if (!available) { readingErrors.delete(name); return null; }', 'if (!available) { readingErrors.delete(name); unavailableReadings.delete(name); return null; }')
replace('catch { check(); readingErrors.add(name); return null; }', '''catch (error) {
        check();
        if (name === "metrics.sensors.fans" && String(error?.message || error).trim() === "SMC key unavailable") {
          readingErrors.delete(name); unavailableReadings.add(name); return null;
        }
        unavailableReadings.delete(name); readingErrors.add(name); return null;
      }''')
replace('check(); readingErrors.delete(name);\n      return value;', 'check(); readingErrors.delete(name); unavailableReadings.delete(name);\n      return value;')
replace('capabilities, state.errors, [...readingErrors].sort(), action.error,', 'capabilities, state.errors, [...readingErrors].sort(), [...unavailableReadings].sort(), action.error,')
replace('return cards.length ? cards : [text(T.noHardware,', '''if (unavailableReadings.has("metrics.sensors.fans")) cards.push(text(optionalFanNotice, {fontSize: 11.5, textColor: C.muted, paddingX: 3}));
      return cards.length ? cards : [text(T.noHardware,''')
(ROOT/'system-monitor.bar').write_text(source)
print("Built system-monitor.bar")
