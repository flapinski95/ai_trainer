import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import styles from "./chat.module.css";

const components: Components = {
  h1: ({ children }) => <h2>{children}</h2>,
  table: ({ children }) => <div className={styles.tableScroll} tabIndex={0} role="region" aria-label="Tabela porównawcza" data-swipe-ignore><table>{children}</table></div>,
  th: ({ children, style }) => <th scope="col" style={style}>{children}</th>,
  a: ({ children, href }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
};

export function CoachMarkdown({ text }: { text: string }) {
  return <div className={styles.markdown}><Markdown remarkPlugins={[remarkGfm]} components={components} skipHtml>{text}</Markdown></div>;
}
