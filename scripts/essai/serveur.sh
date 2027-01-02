set -e
M=/tmp/jfs/media; mkdir -p /tmp/jfs/{config,cache} "$M/films/La Nuit des marees (2006)" "$M/bd/Koro" "$M/livres" /tmp/essai
sudo apt-get install -y -q ffmpeg zip >/dev/null
ffmpeg -loglevel error -f lavfi -i testsrc=size=640x360:rate=12 -f lavfi -i sine=300 -t 900 -c:v libx264 -preset ultrafast -pix_fmt yuv420p -c:a aac "$M/films/La Nuit des marees (2006)/La Nuit des marees (2006).mp4"
cd /tmp; for i in 1 2 3; do ffmpeg -loglevel error -y -f lavfi -i "testsrc2=size=800x1200" -frames:v 1 "p$i.jpg"; done
zip -q "$M/bd/Koro/Koro T07.cbz" p1.jpg p2.jpg p3.jpg
mkdir -p ep/META-INF; printf 'application/epub+zip' > ep/mimetype
echo '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>' > ep/META-INF/container.xml
echo '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Le phare endormi</dc:title><dc:creator>Ida Test</dc:creator><dc:language>fr</dc:language><dc:identifier id="i">x1</dc:identifier></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>' > ep/c.opf
echo '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body><h1>Le phare endormi</h1><p>Texte inventé.</p></body></html>' > ep/a.xhtml
(cd ep && zip -q -X0 "$M/livres/Le phare endormi.epub" mimetype && zip -q -r "$M/livres/Le phare endormi.epub" META-INF c.opf a.xhtml)
docker run -d --name jft -p 8096:8096 -v /tmp/jfs/config:/config -v /tmp/jfs/cache:/cache -v $M:/media:ro jellyfin/jellyfin:12.4 >/dev/null
node "$GITHUB_WORKSPACE/scripts/essai/serveur.cjs"
