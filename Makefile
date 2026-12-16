# ORDAXIS — Debian GNU/Linux
.PHONY: run mcp doctor test check verify capture install uninstall clean deb

ORD := node --no-warnings src/main.ts

run:
	$(ORD) serve

mcp:
	$(ORD) mcp

doctor:
	$(ORD) doctor

test:
	node --test tests/core.test.ts

check:
	node scripts/check-controlled.ts

verify:
	node scripts/verify.ts

capture:
	node --no-warnings scripts/capture.ts

install:
	./install.sh

uninstall:
	./uninstall.sh

deb:
	bash scripts/build-deb.sh

clean:
	rm -rf var
