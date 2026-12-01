/** Allow the wallet to be embedded in HighLevel (custom menu link iframe). */
module.exports = {
  async headers() {
    return [{
      source: "/:path*",
      headers: [{ key: "Content-Security-Policy",
        value: "frame-ancestors 'self' https://*.gohighlevel.com https://*.leadconnectorhq.com https://*.ekoncrm.com https://app.ekoncrm.com" }],
    }];
  },
};
