// src/components/SEO.jsx
import React from 'react';
import { Helmet } from 'react-helmet-async';

/**
 * SEO component – simplifies adding title, description, canonical, and OG tags.
 * Props:
 *   title – page title (string)
 *   description – meta description (string)
 *   canonical – full URL for canonical link (string, optional)
 *   ogImage – URL to open‑graph image (optional)
 *   noIndex – boolean indicating whether to add noindex meta tag
 */
export default function SEO({ title, description, canonical, ogImage, noIndex }) {
  return (
    <Helmet>
      {title && <title>{title}</title>}
      {description && <meta name="description" content={description} />}
      {noIndex && <meta name="robots" content="noindex, nofollow" />}
      {canonical && <link rel="canonical" href={canonical} />}
      {/* Open Graph */}
      {title && <meta property="og:title" content={title} />}
      {description && <meta property="og:description" content={description} />}
      {ogImage && <meta property="og:image" content={ogImage} />}
      <meta property="og:type" content="website" />
      {/* Twitter Card */}
      <meta name="twitter:card" content="summary_large_image" />
      {title && <meta name="twitter:title" content={title} />}
      {description && <meta name="twitter:description" content={description} />}
      {ogImage && <meta name="twitter:image" content={ogImage} />}
    </Helmet>
  );
}
