import { releases } from '../shared/releases';

export default function Changelog() {
  return <div className="stack">
    <header className="page-header"><h1>更新看板</h1><p>每次脸红，都有一点新变化。</p></header>
    {releases.map((release, i) => <details className="glass panel release" key={release.version} open={!i}>
      <summary><b>{release.version}</b>　{release.title}<small>{release.date}</small></summary>
      {release.sections.map(section => <section key={section.title}>
        <h3>{section.title}</h3>
        <ul>{section.items.map((text, j) => <li key={j}>{text.replace(/\*\*|`/g, '')}</li>)}</ul>
      </section>)}
    </details>)}
  </div>;
}
