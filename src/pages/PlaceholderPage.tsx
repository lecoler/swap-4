interface PlaceholderPageProps {
  title: string;
  body: string;
  badge: string;
}

export function PlaceholderPage(props: PlaceholderPageProps) {
  return (
    <section class="placeholder-page">
      <div class="placeholder-card">
        <span class="status-pill">{props.badge}</span>
        <h1>{props.title}</h1>
        <p>{props.body}</p>
      </div>
    </section>
  );
}
