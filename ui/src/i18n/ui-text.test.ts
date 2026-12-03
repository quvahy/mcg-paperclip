import { afterEach, describe, expect, it } from "vitest";
import { i18n } from "./index";
import { tEnum, tUI, uiLocale } from "./ui-text";
import { validateLocaleMessages } from "./locale-validation";
import en from "./catalogs/en-ui.json";
import ru from "./catalogs/ru-ui.json";

afterEach(async () => { await i18n.changeLanguage("en"); });

describe("Russian UI catalog", () => {
  it("covers every English key and preserves substitutions and safe content", () => {
    expect(Object.keys(ru)).toEqual(Object.keys(en));
    expect(validateLocaleMessages(ru, en)).toEqual([]);
  });
  it("translates navigation, administration and interpolated UI copy", async () => {
    await i18n.changeLanguage("ru");
    expect(tUI("Settings")).toBe("Настройки");
    expect(tUI("Tasks")).toBe("Задачи");
    expect(tUI("Permissions")).toBe("Права доступа");
    expect(tUI("Edit {{value0}}", { value0: "user supplied /API/value" })).toBe("Изменить user supplied /API/value");
    expect(uiLocale()).toBe("ru-RU");
  });
  it("preserves the English contract and falls back for other locales", async () => {
    await i18n.changeLanguage("en");
    expect(tUI("Settings")).toBe("Settings");
    expect(tEnum("succeeded")).toBe("succeeded");
    await i18n.changeLanguage("fr");
    expect(tUI("Settings")).toBe("Settings");
    expect(tUI("unregistered UI copy")).toBe("unregistered UI copy");
  });
});
