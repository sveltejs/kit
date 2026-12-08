# @sveltejs/adapter-auto

## 10.0.0

### Major Changes

- breaking: configure Cloudflare Workers deployments with `cloudflare.config.ts` instead of a Wrangler configuration file ([#17707](https://github.com/sveltejs/kit/pull/17707))

- breaking: require `@sveltejs/kit` 3.4.0 or later ([#17899](https://github.com/sveltejs/kit/pull/17899))

### Patch Changes

- Updated dependencies:
  - @sveltejs/kit@3.5.2

## 9.0.0

### Major Changes

- breaking: automatically build for Cloudflare Workers rather than Cloudflare Pages ([#17479](https://github.com/sveltejs/kit/pull/17479))

### Patch Changes

- Updated dependencies:
  - @sveltejs/kit@3.4.0

## 8.0.1

### Patch Changes

- fix: apply the Vite config and plugins of the detected adapter ([#17572](https://github.com/sveltejs/kit/pull/17572))
- Updated dependencies:
  - @sveltejs/kit@3.2.0

## 8.0.0

### Major Changes

- breaking: require SvelteKit 3 ([#15506](https://github.com/sveltejs/kit/pull/15506))

### Minor Changes

- feat: add zero-config deployment support for Render ([#16850](https://github.com/sveltejs/kit/pull/16850))

### Patch Changes

- fix: convert resolved adapter path to a file URL before importing, so builds work on Windows ([#16618](https://github.com/sveltejs/kit/pull/16618))

- fix: allow prerelease versions of SvelteKit 3 to satisfy the peer dependency range ([#16286](https://github.com/sveltejs/kit/pull/16286))
- Updated dependencies:
  - @sveltejs/kit@3.0.0

## 8.0.0-next.4

### Minor Changes

- feat: add zero-config deployment support for Render ([#16850](https://github.com/sveltejs/kit/pull/16850))

### Patch Changes

- Updated dependencies [[`9a4b343`](https://github.com/sveltejs/kit/commit/9a4b343bd8ab0060dc624fbdd139155fc4a0a1dc), [`ee2f55b`](https://github.com/sveltejs/kit/commit/ee2f55b1e3338d2fa92a25fe53d095129edf1002), [`65673a4`](https://github.com/sveltejs/kit/commit/65673a4dd35054c16f8555eb896dfb773d86a556), [`1b79845`](https://github.com/sveltejs/kit/commit/1b79845e117f417b63fa399149816d73882c27ea), [`b12bb78`](https://github.com/sveltejs/kit/commit/b12bb789c17c30e7ff835de4af004d2f3eb36159), [`03f1687`](https://github.com/sveltejs/kit/commit/03f1687fe612ce3d2d9131139b5b188d9cf90c64), [`49f0808`](https://github.com/sveltejs/kit/commit/49f0808f3e983d0cb5a4d586cf0d1678467431ed), [`e7c74bf`](https://github.com/sveltejs/kit/commit/e7c74bf8227dc228cb36e822eaff5992569b830a), [`0876d63`](https://github.com/sveltejs/kit/commit/0876d633145088c7a5213e9f530cf2fed96ce35d), [`9a2b9ba`](https://github.com/sveltejs/kit/commit/9a2b9bacbb2de0533966bb029ef526b357aac086), [`c9f54b5`](https://github.com/sveltejs/kit/commit/c9f54b5d66acd9443d36b0ae9aa0a656809bd7f9), [`22b8152`](https://github.com/sveltejs/kit/commit/22b8152f74882775ac63e1cf96d3016b92ac8256), [`f6d44cf`](https://github.com/sveltejs/kit/commit/f6d44cf007d6c6b54de57f6ae4ef8e2e7fea2f44), [`3c3a27b`](https://github.com/sveltejs/kit/commit/3c3a27bf67a26164266e132dbb7f9266643cf724), [`7f376b1`](https://github.com/sveltejs/kit/commit/7f376b109cd770638806184cf5d8bf4cf88c5bf2), [`8a587c7`](https://github.com/sveltejs/kit/commit/8a587c7b3919408ec66a362eb249fe5cf43f5316), [`aa4f960`](https://github.com/sveltejs/kit/commit/aa4f9605761e686f6aaf414b9186c68ddd2468dc)]:
  - @sveltejs/kit@3.0.0-next.27

## 8.0.0-next.3

### Major Changes

- breaking: require SvelteKit 3

### Patch Changes

- fix: convert resolved adapter path to a file URL before importing, so builds work on Windows

- fix: allow prerelease versions of SvelteKit 3 to satisfy the peer dependency range
- Updated dependencies [[`bbd1e2f`](https://github.com/sveltejs/kit/commit/bbd1e2fcc9af58edb9846393b081be61df4789d5), [`e21d27b`](https://github.com/sveltejs/kit/commit/e21d27ba490c89da98dbad24fca364d0163137c4), [`6044d05`](https://github.com/sveltejs/kit/commit/6044d055031bc17deedc069dc4016565364bd4f4), [`7fb611f`](https://github.com/sveltejs/kit/commit/7fb611fb604e4d74cd889f5fe21ccd255f876382), [`9f06b3a`](https://github.com/sveltejs/kit/commit/9f06b3ac78be30d27b07fc00ea40bda493c573aa), [`8763327`](https://github.com/sveltejs/kit/commit/87633271ce40ac0839be9468598e965bde3cad51), [`7dc2379`](https://github.com/sveltejs/kit/commit/7dc23798cde97b5616049ba8d443a07e8c558bdc), [`a70c3eb`](https://github.com/sveltejs/kit/commit/a70c3eb31fe1e28f1532c84ec569ec7099da3344), [`89f49c7`](https://github.com/sveltejs/kit/commit/89f49c70b7fb4883cf704d2fb57d2d8595790ad2), [`f36b3a4`](https://github.com/sveltejs/kit/commit/f36b3a4cd307bd8c89e03fa191becc175e7b3077), [`1144a63`](https://github.com/sveltejs/kit/commit/1144a63d318c3c3255d06b374bb7a656a469fabf), [`9f06b3a`](https://github.com/sveltejs/kit/commit/9f06b3ac78be30d27b07fc00ea40bda493c573aa)]:
  - @sveltejs/kit@3.0.0-next.15

## 8.0.0-next.2

### Patch Changes

- fix: convert resolved adapter path to a file URL before importing, so builds work on Windows ([#16618](https://github.com/sveltejs/kit/pull/16618))
- Updated dependencies [[`c3f58bb`](https://github.com/sveltejs/kit/commit/c3f58bb0eb6bde790897f1e8b89019bc39a062e5), [`b655dc7`](https://github.com/sveltejs/kit/commit/b655dc7cf043ff01d53e494e9744e548bb3ad9fd), [`a70cc4f`](https://github.com/sveltejs/kit/commit/a70cc4f2ca24e7099c898456085ffe18d191657e), [`b325afb`](https://github.com/sveltejs/kit/commit/b325afb509b54445f678348e88ea2bf0152f4cec), [`e76b3d7`](https://github.com/sveltejs/kit/commit/e76b3d778bacb429fdb40a41b13ff04b54d97c1f), [`58f47eb`](https://github.com/sveltejs/kit/commit/58f47eb94016c5405829667bbc873e027c7b363c), [`fe9d8d9`](https://github.com/sveltejs/kit/commit/fe9d8d939b6d1a07b2957104fda6a1123f5eebd3), [`0c7bbd7`](https://github.com/sveltejs/kit/commit/0c7bbd7bd4a346c560e7cbf9b39ba8bda7c718f0), [`08d7e2a`](https://github.com/sveltejs/kit/commit/08d7e2a1b327d4e68c217f6e7d6b305732c82b1b), [`f70f679`](https://github.com/sveltejs/kit/commit/f70f679143d4330b6d3b7d0e690145b5487df97f), [`0624b26`](https://github.com/sveltejs/kit/commit/0624b2678efd41223f70972f7bff2d81d4a5c7f9), [`0624b26`](https://github.com/sveltejs/kit/commit/0624b2678efd41223f70972f7bff2d81d4a5c7f9), [`f4222ad`](https://github.com/sveltejs/kit/commit/f4222adc504a7041b50325424a3eb86af02961ed), [`089628b`](https://github.com/sveltejs/kit/commit/089628b0d9637578085ad61b5786cd1c4476e399), [`d8617b3`](https://github.com/sveltejs/kit/commit/d8617b3f2f08144f6acfc7c636b89d62b982a33d), [`c7369a1`](https://github.com/sveltejs/kit/commit/c7369a148169dfd51af150c461ff266977b6befd), [`5e5e592`](https://github.com/sveltejs/kit/commit/5e5e592f093d05c6ea30a41a0ebf543829069c5f), [`60057c1`](https://github.com/sveltejs/kit/commit/60057c1d2a1e6429e5f315d587ebc01baef6dc94), [`f70f679`](https://github.com/sveltejs/kit/commit/f70f679143d4330b6d3b7d0e690145b5487df97f), [`38f1528`](https://github.com/sveltejs/kit/commit/38f15289e249942275eab1281516702de08b7a30), [`40092f3`](https://github.com/sveltejs/kit/commit/40092f34aa063d033fc7a4d1d6fb1c10abd8cbf6), [`ff4247e`](https://github.com/sveltejs/kit/commit/ff4247e2376862207dd9df7317f39d8bb8dd9ee4), [`79a5de5`](https://github.com/sveltejs/kit/commit/79a5de581fc1bb708879678b8295706221ba0f0f), [`a70cc4f`](https://github.com/sveltejs/kit/commit/a70cc4f2ca24e7099c898456085ffe18d191657e)]:
  - @sveltejs/kit@3.0.0-next.14

## 8.0.0-next.1

### Patch Changes

- fix: allow prerelease versions of SvelteKit 3 to satisfy the peer dependency range ([#16286](https://github.com/sveltejs/kit/pull/16286))
- Updated dependencies [[`737d119`](https://github.com/sveltejs/kit/commit/737d119730ec163832f838b3813c9cbb75dd799f), [`fa78efb`](https://github.com/sveltejs/kit/commit/fa78efb626031497eecc3a88fa7b6f6da36eca0f), [`07c207e`](https://github.com/sveltejs/kit/commit/07c207ed919570d4ed4954f751056b4f838abdea), [`a47071b`](https://github.com/sveltejs/kit/commit/a47071bb6581fe5f6df4cc47b80e9f0f594624e5), [`14d7d5a`](https://github.com/sveltejs/kit/commit/14d7d5abd9cd8462e4c79ed6a5c10bc43258e97a), [`5c38e51`](https://github.com/sveltejs/kit/commit/5c38e515db7fbb92e5ae01db84b4f0040a02f187), [`0702baa`](https://github.com/sveltejs/kit/commit/0702baa58b2a4600e83b55ef4a85e9cbe3391a4f), [`e1938c6`](https://github.com/sveltejs/kit/commit/e1938c62348b8ccc83e186b1acad76a0a10cc9ea), [`8293144`](https://github.com/sveltejs/kit/commit/8293144b6fbfff9f97cdb1d2224a5eaa04c84fc4), [`f76d7d9`](https://github.com/sveltejs/kit/commit/f76d7d91e18a0afd1f6798c095eb8c170c108cff), [`ab5c253`](https://github.com/sveltejs/kit/commit/ab5c253efb2546ead74db4c8c9b4c7639d97e0ed), [`b557b1b`](https://github.com/sveltejs/kit/commit/b557b1ba76903e1fb0fc3bb87bddc5420332137a), [`4a513e2`](https://github.com/sveltejs/kit/commit/4a513e27ab2ad44dae0c6a4a6c8deda840008530)]:
  - @sveltejs/kit@3.0.0-next.8

## 8.0.0-next.0
### Major Changes


- breaking: require SvelteKit 3 ([#15506](https://github.com/sveltejs/kit/pull/15506))


### Patch Changes

- Updated dependencies [[`fa335bd`](https://github.com/sveltejs/kit/commit/fa335bd8af3a982d68c4d34b813b68887dc7cce8), [`3031d89`](https://github.com/sveltejs/kit/commit/3031d89087d49297e89b6566108a1a1105c38475), [`cb9d416`](https://github.com/sveltejs/kit/commit/cb9d416d05266b6237f2856fb94df5b8a9b04279), [`caf3a18`](https://github.com/sveltejs/kit/commit/caf3a18de6581ab7d454d6fa8ad37ebdbdef95e6), [`4777827`](https://github.com/sveltejs/kit/commit/4777827246727045cf0209399751377564e7951d), [`a2792e2`](https://github.com/sveltejs/kit/commit/a2792e2cdc2dee91c20c7bfd921a104b539abae5), [`ba36148`](https://github.com/sveltejs/kit/commit/ba36148577ed0bc2675034a3d57001d71d328cd1), [`48e8710`](https://github.com/sveltejs/kit/commit/48e8710889b348a039322e05f3d2672327d56184), [`e2f3075`](https://github.com/sveltejs/kit/commit/e2f3075ef299b91175fae116e6a76269002029cf), [`047d6a0`](https://github.com/sveltejs/kit/commit/047d6a0f1c3fd1bc6f90a81177a2834b023a64b3), [`87603d1`](https://github.com/sveltejs/kit/commit/87603d13d009cada171c9b5d5daad5adad4f72de), [`096962c`](https://github.com/sveltejs/kit/commit/096962c47b0b0f63acd0d539d3973797e4867487), [`d545970`](https://github.com/sveltejs/kit/commit/d54597018308068aea5268e6c45b26398cd57607), [`e2f3075`](https://github.com/sveltejs/kit/commit/e2f3075ef299b91175fae116e6a76269002029cf), [`d06affc`](https://github.com/sveltejs/kit/commit/d06affc9246c676fc32b644efc0bbf53b42bc67d), [`8af47eb`](https://github.com/sveltejs/kit/commit/8af47eb06f9a1a883058de059ccf81aab4e85627), [`e2f3075`](https://github.com/sveltejs/kit/commit/e2f3075ef299b91175fae116e6a76269002029cf), [`5c4d130`](https://github.com/sveltejs/kit/commit/5c4d130ea2953464d8b4b462eb5aa4641aa78da1), [`3f11f35`](https://github.com/sveltejs/kit/commit/3f11f35125c5b3625891f0d00d9c7c826e6eaea2), [`caf3a18`](https://github.com/sveltejs/kit/commit/caf3a18de6581ab7d454d6fa8ad37ebdbdef95e6), [`8823037`](https://github.com/sveltejs/kit/commit/8823037b4a341013cc40a9bb688ee23bda3dbb04), [`1d76212`](https://github.com/sveltejs/kit/commit/1d76212740f59ed58839ef569899c653870834fd), [`0dc0548`](https://github.com/sveltejs/kit/commit/0dc0548307a439b6a6f24b14405366ced213f828), [`00d81fa`](https://github.com/sveltejs/kit/commit/00d81fab618435bac95b1bacb5e9734b61ba1af6)]:
  - @sveltejs/kit@3.0.0-next.0

## 7.0.1
### Patch Changes


- feat: update adapter-netlify to version 6 ([`77ab341`](https://github.com/sveltejs/kit/commit/77ab3414d548c79bf106408881c397c6039ee885))

## 7.0.0
### Major Changes


- feat: update adapter-vercel to version 6 ([#14737](https://github.com/sveltejs/kit/pull/14737))

## 6.1.1
### Patch Changes


- chore: update "homepage" field in package.json ([#14579](https://github.com/sveltejs/kit/pull/14579))

## 6.1.0
### Minor Changes


- feat: add Deno as a supported package manager ([#14163](https://github.com/sveltejs/kit/pull/14163))


### Patch Changes

- Updated dependencies [[`ece3906`](https://github.com/sveltejs/kit/commit/ece3906e11ab0eeac3778abc4666f2145f98f22e), [`5ac9d27`](https://github.com/sveltejs/kit/commit/5ac9d2737263364c9b6e63b115b7aa9792bd1b3f), [`fed6331`](https://github.com/sveltejs/kit/commit/fed6331722a3ea47df9dd8ab01ba23f549fe5385), [`69f4e5f`](https://github.com/sveltejs/kit/commit/69f4e5feacfee429025e78b0e1e0a7b2e0639dc9), [`6b34122`](https://github.com/sveltejs/kit/commit/6b34122b4446da545d261ad96217016412b16510), [`9493537`](https://github.com/sveltejs/kit/commit/949353793a2d27e7cc44dddbdbcf40639b33a4b7), [`f67ba09`](https://github.com/sveltejs/kit/commit/f67ba09e43a598e20d7f8bba62bbc0547fd3f8b1)]:
  - @sveltejs/kit@2.28.0

## 6.0.2
### Patch Changes


- chore: add `.git` to the end of `package.json` repository url ([#14134](https://github.com/sveltejs/kit/pull/14134))

- Updated dependencies [[`c968aef`](https://github.com/sveltejs/kit/commit/c968aef5727f978244d5160657b4a7ac651384ae)]:
  - @sveltejs/kit@2.27.3

## 6.0.1
### Patch Changes


- chore: remove `import-meta-resolve` dependency ([#13629](https://github.com/sveltejs/kit/pull/13629))

- Updated dependencies [[`bd1c04662332cbafa843c35a2e783486116af3d5`](https://github.com/sveltejs/kit/commit/bd1c04662332cbafa843c35a2e783486116af3d5), [`09f61ec2a14573e27769edb403c58aea5433a39f`](https://github.com/sveltejs/kit/commit/09f61ec2a14573e27769edb403c58aea5433a39f), [`09f61ec2a14573e27769edb403c58aea5433a39f`](https://github.com/sveltejs/kit/commit/09f61ec2a14573e27769edb403c58aea5433a39f)]:
  - @sveltejs/kit@2.21.0

## 6.0.0
### Major Changes


- feat: upgrade `@sveltejs/adapter-cloudflare` to version 7 ([#13661](https://github.com/sveltejs/kit/pull/13661))

## 5.0.0
### Major Changes


- feat: update Netlify and Cloudflare Pages major versions ([#13615](https://github.com/sveltejs/kit/pull/13615))

## 4.0.0
### Major Changes


- feat: update Vercel, Cloudflare Pages, and Netlify adapter major versions ([#13142](https://github.com/sveltejs/kit/pull/13142))


### Patch Changes

- Updated dependencies [[`1bedcc1cfc1f2d85946c1423f60faa8a2a56148b`](https://github.com/sveltejs/kit/commit/1bedcc1cfc1f2d85946c1423f60faa8a2a56148b), [`e201fa9380a00e072a80a2dcab56de3d77e5b67c`](https://github.com/sveltejs/kit/commit/e201fa9380a00e072a80a2dcab56de3d77e5b67c), [`f3f08582d41b08c3fd1daf742e5703d9cdca7823`](https://github.com/sveltejs/kit/commit/f3f08582d41b08c3fd1daf742e5703d9cdca7823), [`d4bcfccb4503b12fe76140dbb6cfddc81f9419fc`](https://github.com/sveltejs/kit/commit/d4bcfccb4503b12fe76140dbb6cfddc81f9419fc), [`d09bc033123903f359c1ad6fd3a6d8d7fc19298a`](https://github.com/sveltejs/kit/commit/d09bc033123903f359c1ad6fd3a6d8d7fc19298a)]:
  - @sveltejs/kit@2.15.3

## 3.3.1
### Patch Changes


- docs: update URLs for new svelte.dev site ([#12857](https://github.com/sveltejs/kit/pull/12857))

- Updated dependencies [[`dcbe4222a194c5f90cfc0fc020cf065f7a4e4c46`](https://github.com/sveltejs/kit/commit/dcbe4222a194c5f90cfc0fc020cf065f7a4e4c46), [`4cdbf76fbbf0c0ce7f574ef69c8daddcf954d39d`](https://github.com/sveltejs/kit/commit/4cdbf76fbbf0c0ce7f574ef69c8daddcf954d39d), [`3a9b78f04786898ca93f6d4b75ab18d26bc45192`](https://github.com/sveltejs/kit/commit/3a9b78f04786898ca93f6d4b75ab18d26bc45192), [`723eb8b31e6a22c82f730c30e485386c8676b746`](https://github.com/sveltejs/kit/commit/723eb8b31e6a22c82f730c30e485386c8676b746), [`8ec471c875345b751344e67580ff1b772ef2735b`](https://github.com/sveltejs/kit/commit/8ec471c875345b751344e67580ff1b772ef2735b)]:
  - @sveltejs/kit@2.7.3

## 3.3.0
### Minor Changes


- feat: add support for Bun package manager ([#12854](https://github.com/sveltejs/kit/pull/12854))

## 3.2.5
### Patch Changes


- fix: import `node:process` instead of using globals ([#12641](https://github.com/sveltejs/kit/pull/12641))

- Updated dependencies [[`e798ef718f163bed4f93e1918bd8294f765376ad`](https://github.com/sveltejs/kit/commit/e798ef718f163bed4f93e1918bd8294f765376ad)]:
  - @sveltejs/kit@2.5.28

## 3.2.4
### Patch Changes


- chore: configure provenance in a simpler manner ([#12570](https://github.com/sveltejs/kit/pull/12570))

- Updated dependencies [[`087a43d391fc38b8c008fb39a804dc6988974101`](https://github.com/sveltejs/kit/commit/087a43d391fc38b8c008fb39a804dc6988974101)]:
  - @sveltejs/kit@2.5.22

## 3.2.3
### Patch Changes


- chore: package provenance ([#12567](https://github.com/sveltejs/kit/pull/12567))

- Updated dependencies [[`4930a8443caa53bcecee7b690cd28e429b1c8a20`](https://github.com/sveltejs/kit/commit/4930a8443caa53bcecee7b690cd28e429b1c8a20)]:
  - @sveltejs/kit@2.5.21

## 3.2.2

### Patch Changes

- chore: add keywords for discovery in npm search ([#12330](https://github.com/sveltejs/kit/pull/12330))

- Updated dependencies [[`25acb1d9fce998dccd8050b93cf4142c2b082611`](https://github.com/sveltejs/kit/commit/25acb1d9fce998dccd8050b93cf4142c2b082611), [`642c4a4aff4351b786fe6274aa2f0bf7d905faf9`](https://github.com/sveltejs/kit/commit/642c4a4aff4351b786fe6274aa2f0bf7d905faf9), [`0a0e9aa897123ebec50af08e9385b2ca4fc5bb28`](https://github.com/sveltejs/kit/commit/0a0e9aa897123ebec50af08e9385b2ca4fc5bb28)]:
  - @sveltejs/kit@2.5.11

## 3.2.1

### Patch Changes

- fix: bump import-meta-resolve to remove deprecation warnings ([#12240](https://github.com/sveltejs/kit/pull/12240))

- Updated dependencies [[`460d4526c80358958e58a2451fe1b663fdc656e9`](https://github.com/sveltejs/kit/commit/460d4526c80358958e58a2451fe1b663fdc656e9), [`16cd900c304e0cf0f16b484aa61a5ba0531d8751`](https://github.com/sveltejs/kit/commit/16cd900c304e0cf0f16b484aa61a5ba0531d8751)]:
  - @sveltejs/kit@2.5.10

## 3.2.0

### Minor Changes

- feat: add support for Google Cloud Run ([#12015](https://github.com/sveltejs/kit/pull/12015))

## 3.1.1

### Patch Changes

- fix: better error message when using `read` ([#11689](https://github.com/sveltejs/kit/pull/11689))

## 3.1.0

### Minor Changes

- feat: bump Azure adapter version ([#11496](https://github.com/sveltejs/kit/pull/11496))

## 3.0.1

### Patch Changes

- chore: update primary branch from master to main ([`47779436c5f6c4d50011d0ef8b2709a07c0fec5d`](https://github.com/sveltejs/kit/commit/47779436c5f6c4d50011d0ef8b2709a07c0fec5d))

- Updated dependencies [[`47779436c5f6c4d50011d0ef8b2709a07c0fec5d`](https://github.com/sveltejs/kit/commit/47779436c5f6c4d50011d0ef8b2709a07c0fec5d), [`16961e8cd3fa6a7f382153b1ff056bc2aae9b31b`](https://github.com/sveltejs/kit/commit/16961e8cd3fa6a7f382153b1ff056bc2aae9b31b), [`197e01f95652f511160f38b37b9da73a124ecd48`](https://github.com/sveltejs/kit/commit/197e01f95652f511160f38b37b9da73a124ecd48), [`102e4a5ae5b29624302163faf5a20c94a64a5b2c`](https://github.com/sveltejs/kit/commit/102e4a5ae5b29624302163faf5a20c94a64a5b2c), [`f8e3d8b9728c9f1ab63389342c31d7246b6f9db6`](https://github.com/sveltejs/kit/commit/f8e3d8b9728c9f1ab63389342c31d7246b6f9db6)]:
  - @sveltejs/kit@2.0.4

## 3.0.0

### Major Changes

- breaking: require SvelteKit 2 ([#11316](https://github.com/sveltejs/kit/pull/11316))

## 2.1.1

### Patch Changes

- chore(deps): update dependency `import-meta-resolve` to v4 ([#10970](https://github.com/sveltejs/kit/pull/10970))

- Updated dependencies [[`072430ec5`](https://github.com/sveltejs/kit/commit/072430ec5c64782cd25c750f40534fea9cab4b40)]:
  - @sveltejs/kit@1.27.3

## 2.1.0

### Minor Changes

- [feat] support AWS via SST ([#9874](https://github.com/sveltejs/kit/pull/9874))

## 2.0.1

### Patch Changes

- chore: update dependency `import-meta-resolve` to v3 ([#9758](https://github.com/sveltejs/kit/pull/9758))

- Updated dependencies [[`aae5992e4`](https://github.com/sveltejs/kit/commit/aae5992e4568d93b477befe02b4018a59a298262), [`415358258`](https://github.com/sveltejs/kit/commit/415358258797911a8406c3b1e569b7cdcae6b207)]:
  - @sveltejs/kit@1.15.8

## 2.0.0

### Major Changes

- breaking: bump `@sveltejs/kit` peer dependency ([#8740](https://github.com/sveltejs/kit/pull/8740))

### Patch Changes

- Updated dependencies [[`c7648f66`](https://github.com/sveltejs/kit/commit/c7648f6608a413e2654625cbd30f890d2148cf13), [`63613bf1`](https://github.com/sveltejs/kit/commit/63613bf194c18ce50e111585ad770fc93f9e43c7), [`d1f7655e`](https://github.com/sveltejs/kit/commit/d1f7655efdff70d91f94fe0cb0de50ed2511b5e5)]:
  - @sveltejs/kit@1.5.0

## 1.0.3

### Patch Changes

- fix: pin adapter versions ([#8874](https://github.com/sveltejs/kit/pull/8874))

- Updated dependencies [[`f8dd7754`](https://github.com/sveltejs/kit/commit/f8dd7754ea21b11063613aac7d0d6cd98fc28b8e), [`fafe7d5f`](https://github.com/sveltejs/kit/commit/fafe7d5f033b249d554879b5ab7bc641f0ace362), [`e56a13c6`](https://github.com/sveltejs/kit/commit/e56a13c68a7d885f83f519c43f3510f10fee4ca5), [`02bd767d`](https://github.com/sveltejs/kit/commit/02bd767d3277a840b480fe94444cd1c886ef519b), [`97d68b13`](https://github.com/sveltejs/kit/commit/97d68b1381c1e0d052a0978824e96b9f50d248a9), [`2ef9b7d1`](https://github.com/sveltejs/kit/commit/2ef9b7d124809ce6a9804abbeaa4647a99fac97c), [`64a279f7`](https://github.com/sveltejs/kit/commit/64a279f7f92dcd4855af83fcbb09ea5ba1521ee8)]:
  - @sveltejs/kit@1.4.0

## 1.0.2

### Patch Changes

- docs: move adapter docs to site ([#8531](https://github.com/sveltejs/kit/pull/8531))

## 1.0.1

### Patch Changes

- chore: remove superfluous main field from package.json ([#8519](https://github.com/sveltejs/kit/pull/8519))

- Updated dependencies [[`7e2d3405`](https://github.com/sveltejs/kit/commit/7e2d34056e99f371e22406d941b764df365a2649)]:
  - @sveltejs/kit@1.1.1

## 1.0.0

### Major Changes

First major release, see below for the history of changes that lead up to this.
Starting from now all releases follow semver and changes will be listed as Major/Minor/Patch

## 1.0.0-next.91

### Patch Changes

- chore: add peerDependencies, add more specific next version ([#8141](https://github.com/sveltejs/kit/pull/8141))

## 1.0.0-next.90

### Patch Changes

- Upgrade dependencies ([#7852](https://github.com/sveltejs/kit/pull/7852))

## 1.0.0-next.89

### Patch Changes

- defer adapter installation until actually needed ([#7739](https://github.com/sveltejs/kit/pull/7739))

## 1.0.0-next.88

### Patch Changes

- feat: install adapters on demand ([#7462](https://github.com/sveltejs/kit/pull/7462))

## 1.0.0-next.87

### Patch Changes

- Updated dependencies [[`7259ed67`](https://github.com/sveltejs/kit/commit/7259ed67c2bee882135bcf43577611bab6903f90)]:
  - @sveltejs/adapter-netlify@1.0.0-next.84
  - @sveltejs/adapter-vercel@1.0.0-next.81

## 1.0.0-next.86

### Patch Changes

- update dependencies ([#7355](https://github.com/sveltejs/kit/pull/7355))
- Updated dependencies [[`e141513d`](https://github.com/sveltejs/kit/commit/e141513dd395466cc2e1649c8c9bfe36c0633846)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.40
  - @sveltejs/adapter-netlify@1.0.0-next.83
  - @sveltejs/adapter-vercel@1.0.0-next.81

## 1.0.0-next.85

### Patch Changes

- Updated dependencies [[`97d45c0c`](https://github.com/sveltejs/kit/commit/97d45c0cca9c06e71f91a0777d4748f96d400b4d)]:
  - @sveltejs/adapter-netlify@1.0.0-next.82
  - @sveltejs/adapter-vercel@1.0.0-next.80

## 1.0.0-next.84

### Patch Changes

- Updated dependencies [[`8d83708a`](https://github.com/sveltejs/kit/commit/8d83708ab021e367dc0eaa3ed57daf30a56497d7)]:
  - @sveltejs/adapter-vercel@1.0.0-next.80
  - @sveltejs/adapter-netlify@1.0.0-next.81

## 1.0.0-next.83

### Patch Changes

- Updated dependencies [[`b4c26809`](https://github.com/sveltejs/kit/commit/b4c268091b246befb1cb028875781285c9ff4aa5)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.39
  - @sveltejs/adapter-netlify@1.0.0-next.81
  - @sveltejs/adapter-vercel@1.0.0-next.79

## 1.0.0-next.82

### Patch Changes

- Updated dependencies [[`b5a0991c`](https://github.com/sveltejs/kit/commit/b5a0991c1692ff87d04be0cdb0a562a20de113a1)]:
  - @sveltejs/adapter-netlify@1.0.0-next.80
  - @sveltejs/adapter-vercel@1.0.0-next.78

## 1.0.0-next.81

### Patch Changes

- Updated dependencies [[`2555e64b`](https://github.com/sveltejs/kit/commit/2555e64be5ca8433c623e7838dc9c570ad024aed)]:
  - @sveltejs/adapter-netlify@1.0.0-next.79
  - @sveltejs/adapter-vercel@1.0.0-next.77

## 1.0.0-next.80

### Patch Changes

- Updated dependencies [[`d0e63d44`](https://github.com/sveltejs/kit/commit/d0e63d445e19e2df7a5e7d35f42b2ba1ae5e5745)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.38

## 1.0.0-next.79

### Patch Changes

- Updated dependencies [[`ae8225d4`](https://github.com/sveltejs/kit/commit/ae8225d4e547c8bc07d82e516dd49315eddb56c3)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.37
  - @sveltejs/adapter-netlify@1.0.0-next.78
  - @sveltejs/adapter-vercel@1.0.0-next.77

## 1.0.0-next.78

### Patch Changes

- Updated dependencies [[`737160d8`](https://github.com/sveltejs/kit/commit/737160d88cd96323eeac317ed08b4f0d6d83c482)]:
  - @sveltejs/adapter-vercel@1.0.0-next.77
  - @sveltejs/adapter-netlify@1.0.0-next.78

## 1.0.0-next.77

### Patch Changes

- Updated dependencies [[`e40acb56`](https://github.com/sveltejs/kit/commit/e40acb561e32a2ee5bcb6d289ebd1284d7af247b)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.36

## 1.0.0-next.76

### Patch Changes

- Updated dependencies [[`ae2e4bf2`](https://github.com/sveltejs/kit/commit/ae2e4bf2c5fe0aeba4cba21d51362837f66d1949)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.35

## 1.0.0-next.75

### Patch Changes

- Updated dependencies [[`fc1834b7`](https://github.com/sveltejs/kit/commit/fc1834b79ac85066ccb0f995958276628f944147)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.34
  - @sveltejs/adapter-netlify@1.0.0-next.78
  - @sveltejs/adapter-vercel@1.0.0-next.76

## 1.0.0-next.74

### Patch Changes

- feat: support Azure SWA ([#6761](https://github.com/sveltejs/kit/pull/6761))
- Updated dependencies [[`2040baee`](https://github.com/sveltejs/kit/commit/2040baee98cf85fe542e1e38a9fb60ede3f95f1d)]:
  - @sveltejs/adapter-vercel@1.0.0-next.75
  - @sveltejs/adapter-netlify@1.0.0-next.77

## 1.0.0-next.73

### Patch Changes

- Updated dependencies [[`b32b3ac9`](https://github.com/sveltejs/kit/commit/b32b3ac9c05efebfab5651de9bf5cdd0d4d54c12), [`ee5777e3`](https://github.com/sveltejs/kit/commit/ee5777e33695d2ddf1742a5e1d0144674d48d2d3)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.33
  - @sveltejs/adapter-netlify@1.0.0-next.77
  - @sveltejs/adapter-vercel@1.0.0-next.74

## 1.0.0-next.72

### Patch Changes

- Updated dependencies [[`f1e762bf`](https://github.com/sveltejs/kit/commit/f1e762bff16acc56b0d1e10c9cadeada0d25017d)]:
  - @sveltejs/adapter-vercel@1.0.0-next.73
  - @sveltejs/adapter-netlify@1.0.0-next.76

## 1.0.0-next.71

### Patch Changes

- Updated dependencies [[`6b06da84`](https://github.com/sveltejs/kit/commit/6b06da84b2454f42cbf7e8bcb643169af74428db)]:
  - @sveltejs/adapter-netlify@1.0.0-next.76
  - @sveltejs/adapter-vercel@1.0.0-next.72

## 1.0.0-next.70

### Patch Changes

- Updated dependencies [[`4b48d1bd`](https://github.com/sveltejs/kit/commit/4b48d1bd5005dc8e059b17fa42f0d08674aad30c)]:
  - @sveltejs/adapter-vercel@1.0.0-next.72
  - @sveltejs/adapter-netlify@1.0.0-next.75

## 1.0.0-next.69

### Patch Changes

- Updated dependencies [[`c530d337`](https://github.com/sveltejs/kit/commit/c530d33793a228fac684c71ed7926e6217101a90)]:
  - @sveltejs/adapter-netlify@1.0.0-next.75
  - @sveltejs/adapter-vercel@1.0.0-next.71

## 1.0.0-next.68

### Patch Changes

- Updated dependencies [[`331e0a80`](https://github.com/sveltejs/kit/commit/331e0a80b5e63f75c8226ddc93d0b0beefd40de3)]:
  - @sveltejs/adapter-vercel@1.0.0-next.70
  - @sveltejs/adapter-netlify@1.0.0-next.74

## 1.0.0-next.67

### Patch Changes

- Updated dependencies [[`ddd3b630`](https://github.com/sveltejs/kit/commit/ddd3b630090cd098a1038a56765e570339697830)]:
  - @sveltejs/adapter-vercel@1.0.0-next.69
  - @sveltejs/adapter-netlify@1.0.0-next.73

## 1.0.0-next.66

### Patch Changes

- Updated dependencies [[`64449a71`](https://github.com/sveltejs/kit/commit/64449a7138b9b5bce913dce1290bd6ff8a44c906)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.32
  - @sveltejs/adapter-netlify@1.0.0-next.72
  - @sveltejs/adapter-vercel@1.0.0-next.68

## 1.0.0-next.65

### Patch Changes

- Updated dependencies [[`4bd84b32`](https://github.com/sveltejs/kit/commit/4bd84b326889f71c2ebaacfc7f0f1b3a19017a4c)]:
  - @sveltejs/adapter-vercel@1.0.0-next.67
  - @sveltejs/adapter-netlify@1.0.0-next.71

## 1.0.0-next.64

### Patch Changes

- Updated dependencies [[`b1a40552`](https://github.com/sveltejs/kit/commit/b1a40552aa6d9bd16d1f2bb5d7359dcc0101d2ea)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.31
  - @sveltejs/adapter-netlify@1.0.0-next.71
  - @sveltejs/adapter-vercel@1.0.0-next.66

## 1.0.0-next.63

### Patch Changes

- Updated dependencies [[`81917206`](https://github.com/sveltejs/kit/commit/819172065cdda6c695f3fb48e60fa451c1caaae6)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.30
  - @sveltejs/adapter-netlify@1.0.0-next.70
  - @sveltejs/adapter-vercel@1.0.0-next.65

## 1.0.0-next.62

### Patch Changes

- Updated dependencies [[`2a9c1925`](https://github.com/sveltejs/kit/commit/2a9c19252912d61bd840441fe80dc13366af41f7)]:
  - @sveltejs/adapter-vercel@1.0.0-next.64
  - @sveltejs/adapter-netlify@1.0.0-next.69

## 1.0.0-next.61

### Patch Changes

- Updated dependencies [[`bbb8a8e0`](https://github.com/sveltejs/kit/commit/bbb8a8e0f0d2ca6513ecc8da5964877acbebf4b7)]:
  - @sveltejs/adapter-vercel@1.0.0-next.63

## 1.0.0-next.60

### Patch Changes

- Updated dependencies [[`5e7ca20d`](https://github.com/sveltejs/kit/commit/5e7ca20d79682416fb11aefc3f3abe0f1878d188)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.29
  - @sveltejs/adapter-netlify@1.0.0-next.69
  - @sveltejs/adapter-vercel@1.0.0-next.62

## 1.0.0-next.59

### Patch Changes

- Updated dependencies [[`d090a59b`](https://github.com/sveltejs/kit/commit/d090a59b89114f5f4ec605149f28a1e1748358ea)]:
  - @sveltejs/adapter-vercel@1.0.0-next.61

## 1.0.0-next.58

### Patch Changes

- Updated dependencies [[`cdbce6b1`](https://github.com/sveltejs/kit/commit/cdbce6b10e960a8839916ab5db11c79b450541f7)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.28

## 1.0.0-next.57

### Patch Changes

- Updated dependencies [[`10f2105d`](https://github.com/sveltejs/kit/commit/10f2105d5d33640cfd7365b3747c131a90281834)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.27

## 1.0.0-next.56

### Patch Changes

- Updated dependencies [[`31fbb1cb`](https://github.com/sveltejs/kit/commit/31fbb1cb4dc9fd29edff5993bb85da8863b54e79)]:
  - @sveltejs/adapter-netlify@1.0.0-next.68

## 1.0.0-next.55

### Patch Changes

- chore: upgrade TypeScript to 4.7.4 ([#5414](https://github.com/sveltejs/kit/pull/5414))
- Updated dependencies [[`3799a89e`](https://github.com/sveltejs/kit/commit/3799a89e7913b71da4dab749ec1423215c4a20a1)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.26
  - @sveltejs/adapter-netlify@1.0.0-next.67
  - @sveltejs/adapter-vercel@1.0.0-next.60

## 1.0.0-next.54

### Patch Changes

- Updated dependencies [[`320777aa`](https://github.com/sveltejs/kit/commit/320777aad1f0d2141e36738fc440589e3232304d)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.25

## 1.0.0-next.53

### Patch Changes

- Updated dependencies [[`8883ab72`](https://github.com/sveltejs/kit/commit/8883ab72bf2a9ce1815ef8ebd5eb7b028cd5a6dd)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.24
  - @sveltejs/adapter-netlify@1.0.0-next.66
  - @sveltejs/adapter-vercel@1.0.0-next.59

## 1.0.0-next.52

### Patch Changes

- Updated dependencies [[`c399840e`](https://github.com/sveltejs/kit/commit/c399840ecaa33d84e396b6d4c6658c240d248455)]:
  - @sveltejs/adapter-vercel@1.0.0-next.59
  - @sveltejs/adapter-netlify@1.0.0-next.65

## 1.0.0-next.51

### Patch Changes

- Updated dependencies [[`1974386d`](https://github.com/sveltejs/kit/commit/1974386d001beff62d92ca1d174a06c5681d3158)]:
  - @sveltejs/adapter-netlify@1.0.0-next.65
  - @sveltejs/adapter-vercel@1.0.0-next.58

## 1.0.0-next.50

### Patch Changes

- Update dependencies ([#5121](https://github.com/sveltejs/kit/pull/5121))
- Updated dependencies [[`821592f3`](https://github.com/sveltejs/kit/commit/821592f36e4e507cbfa5a0e0a1ee99be9991e827)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.23
  - @sveltejs/adapter-netlify@1.0.0-next.64
  - @sveltejs/adapter-vercel@1.0.0-next.58

## 1.0.0-next.49

### Patch Changes

- Update adapter entrypoint typings to be NodeNext/ESNext-compatible ([#5111](https://github.com/sveltejs/kit/pull/5111))
- Updated dependencies [[`7d5fb308`](https://github.com/sveltejs/kit/commit/7d5fb3083a428c4b045d7845138efdb40e1ebad8)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.22
  - @sveltejs/adapter-netlify@1.0.0-next.63
  - @sveltejs/adapter-vercel@1.0.0-next.57

## 1.0.0-next.48

### Patch Changes

- Updated dependencies [[`60370cc2`](https://github.com/sveltejs/kit/commit/60370cc242ff0879401d3b10eb38e9c22e41b7ab), [`f0fb175d`](https://github.com/sveltejs/kit/commit/f0fb175dda834807dc51964105e4ecce33c4ad0b)]:
  - @sveltejs/adapter-vercel@1.0.0-next.56
  - @sveltejs/adapter-cloudflare@1.0.0-next.21
  - @sveltejs/adapter-netlify@1.0.0-next.62

## 1.0.0-next.47

### Patch Changes

- Add types to pkg.exports ([#5045](https://github.com/sveltejs/kit/pull/5045))
- Updated dependencies [[`9b13c61c`](https://github.com/sveltejs/kit/commit/9b13c61c68ac4fe601e0a95cf958f7b63fa7a754)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.20
  - @sveltejs/adapter-netlify@1.0.0-next.61
  - @sveltejs/adapter-vercel@1.0.0-next.55

## 1.0.0-next.46

### Patch Changes

- Updated dependencies [[`e3c9073a`](https://github.com/sveltejs/kit/commit/e3c9073a8b43f1dd4aa871639b61cb974a1f110e)]:
  - @sveltejs/adapter-netlify@1.0.0-next.60
  - @sveltejs/adapter-vercel@1.0.0-next.54

## 1.0.0-next.45

### Patch Changes

- Updated dependencies [[`c660143a`](https://github.com/sveltejs/kit/commit/c660143ad2b90ea3a1ae18247c553da2538750a0)]:
  - @sveltejs/adapter-netlify@1.0.0-next.59
  - @sveltejs/adapter-vercel@1.0.0-next.54

## 1.0.0-next.44

### Patch Changes

- Updated dependencies [[`a452bd83`](https://github.com/sveltejs/kit/commit/a452bd83ac5feb27040a1cb364395c9ae5c04107)]:
  - @sveltejs/adapter-vercel@1.0.0-next.53

## 1.0.0-next.43

### Patch Changes

- Updated dependencies [[`0efa319d`](https://github.com/sveltejs/kit/commit/0efa319d0a03c180a66845d1a4933589084ddb48), [`3d34924c`](https://github.com/sveltejs/kit/commit/3d34924c3f3c1af75c326c6d92cdbfb263f0492a), [`e685c5ae`](https://github.com/sveltejs/kit/commit/e685c5aecdefbc57fcbec5624ed43fd7dd01a037)]:
  - @sveltejs/adapter-netlify@1.0.0-next.58
  - @sveltejs/adapter-vercel@1.0.0-next.52

## 1.0.0-next.42

### Patch Changes

- Updated dependencies [[`7609ad07`](https://github.com/sveltejs/kit/commit/7609ad0759c895600198eaf4345d735c7c6d1166), [`7609ad07`](https://github.com/sveltejs/kit/commit/7609ad0759c895600198eaf4345d735c7c6d1166)]:
  - @sveltejs/adapter-vercel@1.0.0-next.51
  - @sveltejs/adapter-netlify@1.0.0-next.57

## 1.0.0-next.41

### Patch Changes

- Updated dependencies [[`3b83249b`](https://github.com/sveltejs/kit/commit/3b83249ba22353ccfe592d265d2c3b8b71c2c224)]:
  - @sveltejs/adapter-netlify@1.0.0-next.57
  - @sveltejs/adapter-vercel@1.0.0-next.50

## 1.0.0-next.40

### Patch Changes

- Updated dependencies [[`f9c30302`](https://github.com/sveltejs/kit/commit/f9c30302d8639983ea2e13bf532f34dbaa78d199)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.19
  - @sveltejs/adapter-netlify@1.0.0-next.56
  - @sveltejs/adapter-vercel@1.0.0-next.50

## 1.0.0-next.39

### Patch Changes

- Updated dependencies [[`6821d642`](https://github.com/sveltejs/kit/commit/6821d642478c692ed028e91d8d08c9754aa1db2f)]:
  - @sveltejs/adapter-vercel@1.0.0-next.50
  - @sveltejs/adapter-netlify@1.0.0-next.55

## 1.0.0-next.38

### Patch Changes

- Updated dependencies [[`40e50322`](https://github.com/sveltejs/kit/commit/40e50322cd4487d818198f879b90166eccd31c78)]:
  - @sveltejs/adapter-netlify@1.0.0-next.55

## 1.0.0-next.37

### Patch Changes

- Updated dependencies [[`f862a784`](https://github.com/sveltejs/kit/commit/f862a7844349ab3a233fdc67e0cc8025fde385c6)]:
  - @sveltejs/adapter-netlify@1.0.0-next.54
  - @sveltejs/adapter-vercel@1.0.0-next.49

## 1.0.0-next.36

### Patch Changes

- Updated dependencies [[`f15af292`](https://github.com/sveltejs/kit/commit/f15af292f5e91dac4cd526f9ad538b5d593505ce), [`e82fe2b5`](https://github.com/sveltejs/kit/commit/e82fe2b519d3dd84aa77cdd62f4b251874019a6b)]:
  - @sveltejs/adapter-vercel@1.0.0-next.49
  - @sveltejs/adapter-netlify@1.0.0-next.53

## 1.0.0-next.35

### Patch Changes

- Updated dependencies [[`467cdb97`](https://github.com/sveltejs/kit/commit/467cdb9713e7d6a3355a35ffb5ee17bcd58a9c30), [`b228fb5b`](https://github.com/sveltejs/kit/commit/b228fb5b119641dca59dcb57d94700ebe3b79155), [`41db4a36`](https://github.com/sveltejs/kit/commit/41db4a36f3673c4b174d872a47afd1efd0db35c4)]:
  - @sveltejs/adapter-vercel@1.0.0-next.48
  - @sveltejs/adapter-cloudflare@1.0.0-next.18
  - @sveltejs/adapter-netlify@1.0.0-next.52

## 1.0.0-next.34

### Patch Changes

- Updated dependencies [[`316943fc`](https://github.com/sveltejs/kit/commit/316943fc2ea3272060636e12eccac430667fc562), [`08bb98c8`](https://github.com/sveltejs/kit/commit/08bb98c8d4f3431bf3e43faeec08ec9669b70e51)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.17
  - @sveltejs/adapter-netlify@1.0.0-next.51
  - @sveltejs/adapter-vercel@1.0.0-next.47

## 1.0.0-next.33

### Patch Changes

- Updated dependencies [[`268ee6b9`](https://github.com/sveltejs/kit/commit/268ee6b921ee9cab9f5995b6c5144b3d903ed02a)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.16
  - @sveltejs/adapter-netlify@1.0.0-next.51
  - @sveltejs/adapter-vercel@1.0.0-next.47

## 1.0.0-next.32

### Patch Changes

- Select adapter immediately ([#4299](https://github.com/sveltejs/kit/pull/4299))
- Updated dependencies []:
  - @sveltejs/adapter-netlify@1.0.0-next.50
  - @sveltejs/adapter-vercel@1.0.0-next.46

## 1.0.0-next.31

### Patch Changes

- Updated dependencies [[`8aa2920b`](https://github.com/sveltejs/kit/commit/8aa2920b9a05ab2907ee2ffbe9f273ab8e2dbc69)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.15
  - @sveltejs/adapter-netlify@1.0.0-next.50
  - @sveltejs/adapter-vercel@1.0.0-next.46

## 1.0.0-next.30

### Patch Changes

- Updated dependencies [[`8c08aa50`](https://github.com/sveltejs/kit/commit/8c08aa505a0b5238cdc2fbe8408b89ff495da1f7)]:
  - @sveltejs/adapter-netlify@1.0.0-next.49
  - @sveltejs/adapter-cloudflare@1.0.0-next.14
  - @sveltejs/adapter-vercel@1.0.0-next.45

## 1.0.0-next.29

### Patch Changes

- Updated dependencies [[`dcb856f8`](https://github.com/sveltejs/kit/commit/dcb856f89ccc5c823fa604fb20e75d88323f83ca)]:
  - @sveltejs/adapter-netlify@1.0.0-next.48
  - @sveltejs/adapter-vercel@1.0.0-next.45
  - @sveltejs/adapter-cloudflare@1.0.0-next.14

## 1.0.0-next.28

### Patch Changes

- Updated dependencies [[`c1bf43e4`](https://github.com/sveltejs/kit/commit/c1bf43e4cc34f565089d82f8579e46ea12ae618e)]:
  - @sveltejs/adapter-netlify@1.0.0-next.47
  - @sveltejs/adapter-cloudflare@1.0.0-next.14
  - @sveltejs/adapter-vercel@1.0.0-next.44

## 1.0.0-next.27

### Patch Changes

- Bumping versions again ([#4090](https://github.com/sveltejs/kit/pull/4090))
- Updated dependencies [[`69401762`](https://github.com/sveltejs/kit/commit/694017624ec8f1abaad7ebefb867bb065f7adf05)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.14

## 1.0.0-next.26

### Patch Changes

- Attempt to force @next version bump ([#4088](https://github.com/sveltejs/kit/pull/4088))
- Updated dependencies [[`46f44a61`](https://github.com/sveltejs/kit/commit/46f44a61624bed525e393e669da9b7db566a1e18)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.13

## 1.0.0-next.25

### Patch Changes

- Attempt to bump @next version of adapter-auto ([#4082](https://github.com/sveltejs/kit/pull/4082))

## 1.0.0-next.24

### Patch Changes

- Updated dependencies [[`f223f91a`](https://github.com/sveltejs/kit/commit/f223f91ab8346fb8fc376393603956e72baa6369)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.12
  - @sveltejs/adapter-netlify@1.0.0-next.46
  - @sveltejs/adapter-vercel@1.0.0-next.44

## 1.0.0-next.23

### Patch Changes

- Updated dependencies [[`9ee49342`](https://github.com/sveltejs/kit/commit/9ee493426a5571b20d5d84eb59b4b7ded9f3438d)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.11
  - @sveltejs/adapter-netlify@1.0.0-next.45
  - @sveltejs/adapter-vercel@1.0.0-next.43

## 1.0.0-next.22

### Patch Changes

- Updated dependencies [[`b05c9f13`](https://github.com/sveltejs/kit/commit/b05c9f13ec4b61053962b99a62794ee3831bf345)]:
  - @sveltejs/adapter-vercel@1.0.0-next.43

## 1.0.0-next.21

### Patch Changes

- Updated dependencies [[`68fd6843`](https://github.com/sveltejs/kit/commit/68fd684344a0650420a5b9bffa1c91333dcbaa98)]:
  - @sveltejs/adapter-vercel@1.0.0-next.42
  - @sveltejs/adapter-cloudflare@1.0.0-next.10
  - @sveltejs/adapter-netlify@1.0.0-next.45

## 1.0.0-next.20

### Patch Changes

- fix links pointing to multi-page docs ([#3815](https://github.com/sveltejs/kit/pull/3815))
- Updated dependencies []:
  - @sveltejs/adapter-cloudflare@1.0.0-next.10
  - @sveltejs/adapter-netlify@1.0.0-next.45
  - @sveltejs/adapter-vercel@1.0.0-next.41

## 1.0.0-next.19

### Patch Changes

- Updated dependencies [[`b33f75a4`](https://github.com/sveltejs/kit/commit/b33f75a4edc49d345baf3f6a5bd232232223dcc5)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.10
  - @sveltejs/adapter-netlify@1.0.0-next.45
  - @sveltejs/adapter-vercel@1.0.0-next.41

## 1.0.0-next.18

### Patch Changes

- Updated dependencies [[`48f48162`](https://github.com/sveltejs/kit/commit/48f481626908377aa156a4cc4e177d2d7d663c81)]:
  - @sveltejs/adapter-vercel@1.0.0-next.40
  - @sveltejs/adapter-cloudflare@1.0.0-next.9
  - @sveltejs/adapter-netlify@1.0.0-next.44

## 1.0.0-next.17

### Patch Changes

- Updated dependencies [[`667bc815`](https://github.com/sveltejs/kit/commit/667bc8152d094c4537cfc3329dba7c6bb4b9eac1)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.9
  - @sveltejs/adapter-netlify@1.0.0-next.44
  - @sveltejs/adapter-vercel@1.0.0-next.39

## 1.0.0-next.16

### Patch Changes

- Updated dependencies [[`90664c9d`](https://github.com/sveltejs/kit/commit/90664c9dd9749086ac0b34aa2acd625174af80cf)]:
  - @sveltejs/adapter-netlify@1.0.0-next.44
  - @sveltejs/adapter-cloudflare@1.0.0-next.8
  - @sveltejs/adapter-vercel@1.0.0-next.39

## 1.0.0-next.15

### Patch Changes

- Updated dependencies [[`1795843a`](https://github.com/sveltejs/kit/commit/1795843ac8551cc06009bd5868c7ef2a65c00200)]:
  - @sveltejs/adapter-netlify@1.0.0-next.43

## 1.0.0-next.14

### Patch Changes

- Updated dependencies [[`4d58e10c`](https://github.com/sveltejs/kit/commit/4d58e10c36cab47d40c161a87c82512bebeb6b90)]:
  - @sveltejs/adapter-netlify@1.0.0-next.42
  - @sveltejs/adapter-cloudflare@1.0.0-next.8
  - @sveltejs/adapter-vercel@1.0.0-next.39

## 1.0.0-next.13

### Patch Changes

- Updated dependencies [[`ee906a3b`](https://github.com/sveltejs/kit/commit/ee906a3b2b103e4523eb1b6bb13f04d03eb35238)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.8
  - @sveltejs/adapter-netlify@1.0.0-next.41
  - @sveltejs/adapter-vercel@1.0.0-next.39

## 1.0.0-next.12

### Patch Changes

- Updated dependencies [[`49114b9a`](https://github.com/sveltejs/kit/commit/49114b9a37e93335b027865e68fa4d58a0a7a2e5)]:
  - @sveltejs/adapter-netlify@1.0.0-next.40
  - @sveltejs/adapter-vercel@1.0.0-next.38
  - @sveltejs/adapter-cloudflare@1.0.0-next.7

## 1.0.0-next.11

### Patch Changes

- Allow `__fetchPolyfill()` to run several times ([#3377](https://github.com/sveltejs/kit/pull/3377))
- Updated dependencies [[`7569bb27`](https://github.com/sveltejs/kit/commit/7569bb27a640c2bbff6ac02a4c44fdf456bdc227)]:
  - @sveltejs/adapter-netlify@1.0.0-next.39
  - @sveltejs/adapter-vercel@1.0.0-next.37

## 1.0.0-next.10

### Patch Changes

- Updated dependencies [[`e100b426`](https://github.com/sveltejs/kit/commit/e100b4269f159016d7235869d002b8a623d8066b)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.7
  - @sveltejs/adapter-netlify@1.0.0-next.38
  - @sveltejs/adapter-vercel@1.0.0-next.36

## 1.0.0-next.9

### Patch Changes

- Updated dependencies [[`0f6196fd`](https://github.com/sveltejs/kit/commit/0f6196fd52d59b20df661743dee274e0040813b8)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.6

## 1.0.0-next.8

### Patch Changes

- Updated dependencies [[`a34370c1`](https://github.com/sveltejs/kit/commit/a34370c14af0179b0194deae3050330379cf138d)]:
  - @sveltejs/adapter-vercel@1.0.0-next.35
  - @sveltejs/adapter-cloudflare@1.0.0-next.5
  - @sveltejs/adapter-netlify@1.0.0-next.37

## 1.0.0-next.7

### Patch Changes

- Updated dependencies [[`a1c02e15`](https://github.com/sveltejs/kit/commit/a1c02e158ae324953c1588aefeae35eee23280bf)]:
  - @sveltejs/adapter-vercel@1.0.0-next.34

## 1.0.0-next.6

### Patch Changes

- Overhaul adapter API ([#2931](https://github.com/sveltejs/kit/pull/2931))
- Updated dependencies [[`ecb423b5`](https://github.com/sveltejs/kit/commit/ecb423b54d459be8c0693c723799be4171369afd), [`ecb423b5`](https://github.com/sveltejs/kit/commit/ecb423b54d459be8c0693c723799be4171369afd), [`c096899f`](https://github.com/sveltejs/kit/commit/c096899f12c96de34811b6f9ebfc1601d39daa2e), [`ecb423b5`](https://github.com/sveltejs/kit/commit/ecb423b54d459be8c0693c723799be4171369afd), [`ecb423b5`](https://github.com/sveltejs/kit/commit/ecb423b54d459be8c0693c723799be4171369afd)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.5
  - @sveltejs/adapter-netlify@1.0.0-next.37
  - @sveltejs/adapter-vercel@1.0.0-next.33

## 1.0.0-next.5

### Patch Changes

- Updated dependencies [[`ad321f8d`](https://github.com/sveltejs/kit/commit/ad321f8d7dadf3f5b874d5aa434776a968e1bc8b)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.4
  - @sveltejs/adapter-netlify@1.0.0-next.36
  - @sveltejs/adapter-vercel@1.0.0-next.32

## 1.0.0-next.4

### Patch Changes

- Updated dependencies [[`318072b7`](https://github.com/sveltejs/kit/commit/318072b786fe018507ae13df6da2f0bb693587e8)]:
  - @sveltejs/adapter-cloudflare@1.0.0-next.3
  - @sveltejs/adapter-netlify@1.0.0-next.36
  - @sveltejs/adapter-vercel@1.0.0-next.32

## 1.0.0-next.3

### Patch Changes

- Remove ANSI codes ([#2897](https://github.com/sveltejs/kit/pull/2897))

* Fix platform detection order ([#2897](https://github.com/sveltejs/kit/pull/2897))

## 1.0.0-next.2

### Patch Changes

- Add missing file to adapter-auto package ([#2891](https://github.com/sveltejs/kit/pull/2891))

## 1.0.0-next.1

### Patch Changes

- Force republish ([#2885](https://github.com/sveltejs/kit/pull/2885))

## 1.0.0-next.0

### Patch Changes

- Add adapter-auto ([#2867](https://github.com/sveltejs/kit/pull/2867))
