import type { MetadataRoute } from "next";

/** Private office sweepstake — keep the whole site out of search indexes. The
 *  proxy also sends X-Robots-Tag: noindex on every response. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", disallow: "/" },
  };
}
