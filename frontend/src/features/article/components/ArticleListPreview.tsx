export interface ArticleListPreviewProps {
  title: string;
  tag: string | undefined;
  cover: string | null;
  excerpt: string;
}

/** Beside the text in the Write view: the article as Explore and the lists will show it. */
export function ArticleListPreview({ title, tag, cover, excerpt }: ArticleListPreviewProps) {
  return (
    <section className="aic-editor-card" aria-label="How it looks in lists">
      <h2>How it looks in lists</h2>
      {cover ? <img key={cover} src={cover} alt="" referrerPolicy="no-referrer" /> : null}
      <p className="aic-editor-card-reason">New article{tag ? ` in #${tag}` : ''}</p>
      <p className="aic-editor-card-title">{title.trim() || 'Title'}</p>
      {excerpt ? <p className="aic-editor-card-text">{excerpt}</p> : null}
      <p className="aic-editor-card-note">
        {cover
          ? 'The cover is the first image in your article. Move another image to the top to change it.'
          : 'Add an image to your article and it becomes the cover here.'}
      </p>
    </section>
  );
}
