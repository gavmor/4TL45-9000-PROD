import { t } from "../i18n.js";
import { Icon } from "../icon.js";

// How the crew pages say no: a refusal with what to do, and NO ANSWER, which is never one: it may have landed.


export function Refusal({ title, text }: { title: string; text: string }) {
  return <div className="inline-error" role="alert"><Icon id="roll.panic" /><span><strong>{title}</strong> · <span>{text}</span></span></div>;
}

export function NoAnswer() {
  return (
    <div className="no-answer" role="alert">
      <Icon id="com.latency" />
      <div><strong>{t("room.error.noAnswer")}</strong> <span>{t("room.error.noAnswerText")}</span></div>
    </div>
  );
}
