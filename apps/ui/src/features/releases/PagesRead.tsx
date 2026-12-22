import { getPagePath, type PageReference, type ReleaseReport } from "@shipgate/core";
import { Fragment } from "react";

import { AppLink } from "@/components/AppLink";

/** The Confluence pages behind a report, and how to write them. */
export function PagesRead({ report }: { readonly report: ReleaseReport }) {
  const { projectKey, version, notesPages, freezePages, notChecked } = report;
  const isUnread = (subject: string): boolean => notChecked.some((gap) => gap.subject === subject);
  return (
    <section className="section" aria-labelledby="pages-title">
      <h3 id="pages-title">Pages ShipGate reads</h3>
      <dl className="pages">
        <dt>Release notes</dt>
        <dd>
          <PageLinks
            pages={notesPages}
            none={isUnread("Release notes") ? "Not read." : `No page for ${version.name} yet.`}
          />
        </dd>
        <dt>Release freezes</dt>
        <dd>
          <PageLinks
            pages={freezePages}
            none={
              isUnread("Release freezes") ? "Not read." : "No page with the label release-freeze."
            }
          />
        </dd>
      </dl>
      <p className="hint">
        Release notes are a page with the label <code>release-notes</code> and the version name in
        its title, such as <code>Release notes {version.name}</code>. Name each issue by its key,
        such as <code>{projectKey}-12</code>.
      </p>
      <p className="hint">
        A freeze is a page with the label <code>release-freeze</code> where a table row, list item
        or paragraph holds the first and the last day, such as{" "}
        <code className="example">2026-12-24 to 2027-01-02, Winter break</code>. Write each date as
        year-month-day, or insert it with <code>/date</code>.
      </p>
    </section>
  );
}

function PageLinks({
  pages,
  none,
}: {
  readonly pages: readonly PageReference[];
  readonly none: string;
}) {
  if (pages.length === 0) {
    return <>{none}</>;
  }
  return (
    <>
      {pages.map(({ pageId, title }, index) => (
        <Fragment key={pageId}>
          {index > 0 && ", "}
          <AppLink to={getPagePath(pageId)}>{title}</AppLink>
        </Fragment>
      ))}
    </>
  );
}
