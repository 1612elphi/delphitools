import { ERRATA_MIME } from './polyglot';

export const DOCX =
	'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX =
	'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PPTX =
	'application/vnd.openxmlformats-officedocument.presentationml.presentation';

/** label, short, extensions */
export const FORMATS: Record<string, [string, string, ...string[]]> = {
	'image/png': ['PNG image', 'PNG', 'png'],
	'image/apng': ['Animated PNG', 'APNG', 'png', 'apng'],
	'image/jpeg': ['JPEG image', 'JPEG', 'jpg', 'jpeg', 'jfif', 'jpe'],
	'image/webp': ['WebP image', 'WEBP', 'webp'],
	'image/gif': ['GIF image', 'GIF', 'gif'],
	'image/bmp': ['BMP image', 'BMP', 'bmp', 'dib'],
	'image/avif': ['AVIF image', 'AVIF', 'avif'],
	'image/jxl': ['JPEG XL image', 'JXL', 'jxl'],
	'image/jp2': ['JPEG 2000', 'JP2', 'jp2', 'j2k'],
	'image/tiff': ['TIFF image', 'TIFF', 'tif', 'tiff'],
	'image/heic': ['HEIC image', 'HEIC', 'heic', 'heif'],
	'image/heif': ['HEIF image', 'HEIF', 'heif', 'heic'],
	'image/vnd.adobe.photoshop': ['Photoshop image', 'PSD', 'psd', 'psb'],
	'image/x-tga': ['TGA image', 'TGA', 'tga'],
	'image/svg+xml': ['SVG image', 'SVG', 'svg'],
	'image/vnd.microsoft.icon': ['Windows icon', 'ICO', 'ico'],
	'image/x-exr': ['OpenEXR image', 'EXR', 'exr'],
	'image/vnd.radiance': ['Radiance HDR', 'HDR', 'hdr'],
	'image/x-xcf': ['GIMP image', 'XCF', 'xcf'],
	'image/x-portable-bitmap': ['PBM image', 'PBM', 'pbm'],
	'image/x-portable-greymap': ['PGM image', 'PGM', 'pgm'],
	'image/x-portable-pixmap': ['PPM image', 'PPM', 'ppm'],
	'audio/mpeg': ['MP3 audio', 'MP3', 'mp3', 'mpga'],
	'audio/flac': ['FLAC audio', 'FLAC', 'flac'],
	'audio/wav': ['WAV audio', 'WAV', 'wav', 'wave'],
	'audio/ogg': ['Ogg audio', 'OGG', 'ogg', 'oga', 'opus'],
	'audio/mp4': ['M4A audio', 'M4A', 'm4a', 'mp4'],
	'audio/aac': ['AAC audio', 'AAC', 'aac'],
	'audio/x-aiff': ['AIFF audio', 'AIFF', 'aif', 'aiff', 'aifc'],
	'audio/webm': ['WebM audio', 'WEBM', 'webm', 'weba'],
	'audio/midi': ['MIDI file', 'MIDI', 'mid', 'midi'],
	'video/mp4': ['MP4 video', 'MP4', 'mp4', 'm4v', 'm4a'],
	'video/quicktime': ['MOV video', 'MOV', 'mov', 'qt', 'mp4'],
	'video/webm': ['WebM video', 'WEBM', 'webm'],
	'video/x-matroska': ['MKV video', 'MKV', 'mkv', 'mka', 'mk3d'],
	'video/ogg': ['Ogg video', 'OGV', 'ogv', 'ogg'],
	'video/x-msvideo': ['AVI video', 'AVI', 'avi'],
	'video/mpeg': ['MPEG video', 'MPEG', 'mpg', 'mpeg'],
	'video/mp2t': ['MPEG-TS video', 'TS', 'm2ts', 'mts'],
	'video/3gpp': ['3GP video', '3GP', '3gp'],
	'video/x-flv': ['FLV video', 'FLV', 'flv'],
	'video/x-ms-asf': ['WMV video', 'WMV', 'wmv', 'asf'],
	'application/pdf': ['PDF document', 'PDF', 'pdf'],
	[DOCX]: ['Word document', 'DOCX', 'docx'],
	[XLSX]: ['Excel spreadsheet', 'XLSX', 'xlsx'],
	[PPTX]: ['PowerPoint presentation', 'PPTX', 'pptx'],
	'application/msword': ['Word document', 'DOC', 'doc'],
	'application/vnd.ms-excel': ['Excel spreadsheet', 'XLS', 'xls'],
	'application/vnd.ms-powerpoint': [
		'PowerPoint presentation',
		'PPT',
		'ppt',
	],
	'application/vnd.oasis.opendocument.text': [
		'OpenDocument text',
		'ODT',
		'odt',
	],
	'application/vnd.oasis.opendocument.spreadsheet': [
		'OpenDocument spreadsheet',
		'ODS',
		'ods',
	],
	'application/vnd.oasis.opendocument.presentation': [
		'OpenDocument presentation',
		'ODP',
		'odp',
	],
	'application/epub+zip': ['EPUB book', 'EPUB', 'epub'],
	'application/rtf': ['RTF document', 'RTF', 'rtf'],
	'text/plain': ['Plain text', 'TXT', 'txt', 'text', 'log'],
	'text/markdown': ['Markdown', 'MD', 'md', 'markdown'],
	'text/html': ['HTML document', 'HTML', 'html', 'htm', 'xhtml'],
	'text/x-tex': ['LaTeX document', 'TEX', 'tex', 'ltx'],
	'text/x-rst': ['reStructuredText', 'RST', 'rst'],
	'text/x-org': ['Org document', 'ORG', 'org'],
	'text/x-wiki': ['MediaWiki text', 'WIKI', 'wiki'],
	'text/x-textile': ['Textile', 'TEXTILE', 'textile'],
	'text/x-typst': ['Typst document', 'TYP', 'typ'],
	'application/x-ipynb+json': ['Jupyter notebook', 'IPYNB', 'ipynb'],
	'application/json': ['JSON', 'JSON', 'json'],
	'application/yaml': ['YAML', 'YAML', 'yaml', 'yml'],
	'application/toml': ['TOML', 'TOML', 'toml'],
	'text/csv': ['CSV', 'CSV', 'csv', 'tsv'],
	'application/xml': ['XML', 'XML', 'xml'],
	'application/vnd.apache.parquet': ['Parquet', 'PARQUET', 'parquet'],
	'application/vnd.sqlite3': [
		'SQLite database',
		'SQLITE',
		'sqlite',
		'sqlite3',
	],
	'application/sql': ['SQL', 'SQL', 'sql'],
	'application/x-subrip': ['SRT subtitles', 'SRT', 'srt'],
	'text/vtt': ['WebVTT subtitles', 'VTT', 'vtt'],
	'text/x-ass': ['ASS subtitles', 'ASS', 'ass', 'ssa'],
	'application/zip': ['ZIP archive', 'ZIP', 'zip'],
	'application/x-tar': ['TAR archive', 'TAR', 'tar'],
	'application/gzip': ['Gzip archive', 'GZ', 'gz', 'tgz'],
	'application/x-bzip2': ['Bzip2 archive', 'BZ2', 'bz2', 'tbz2'],
	'application/x-xz': ['XZ archive', 'XZ', 'xz', 'txz'],
	'application/x-7z-compressed': ['7-Zip archive', '7Z', '7z'],
	'application/vnd.rar': ['RAR archive', 'RAR', 'rar'],
	'application/java-archive': ['Java archive', 'JAR', 'jar'],
	'application/x-errata-document': ['Errata document', 'ATA', 'ata'],
	// truetype .otf files exist
	'font/ttf': ['TrueType font', 'TTF', 'ttf', 'otf'],
	'font/otf': ['OpenType font', 'OTF', 'otf'],
	'font/woff': ['WOFF font', 'WOFF', 'woff'],
	'font/woff2': ['WOFF2 font', 'WOFF2', 'woff2'],
	'application/x-font-type1': ['Type 1 font', 'PFB', 'pfb'],
	'application/rdf+xml': ['XMP metadata', 'XMP', 'xmp'],
	'application/vnd.iccprofile': ['ICC profile', 'ICC', 'icc', 'icm'],
	'model/stl': ['STL model', 'STL', 'stl'],
	'model/obj': ['OBJ model', 'OBJ', 'obj'],
	'model/x-ply': ['PLY model', 'PLY', 'ply'],
	'model/gltf-binary': ['GLB model', 'GLB', 'glb'],
	'model/gltf+json': ['glTF model', 'GLTF', 'gltf'],
	'model/3mf': ['3MF model', '3MF', '3mf'],
	'model/vnd.usdz+zip': ['USDZ model', 'USDZ', 'usdz'],
	'application/x-empty': ['Empty file', 'EMPTY'],
	'application/octet-stream': ['Binary data', 'BIN'],
};

// libmagic, browser mime aliases
const ALIASES: Record<string, string> = {
	'image/x-ms-bmp': 'image/bmp',
	'image/x-icon': 'image/vnd.microsoft.icon',
	'audio/x-flac': 'audio/flac',
	'audio/x-wav': 'audio/wav',
	'audio/x-m4a': 'audio/mp4',
	'audio/x-hx-aac-adts': 'audio/aac',
	'text/rtf': 'application/rtf',
	'text/xml': 'application/xml',
	'application/x-sqlite3': 'application/vnd.sqlite3',
	'application/x-gzip': 'application/gzip',
	'application/x-rar': 'application/vnd.rar',
};

export const canonical = (mime: string) => ALIASES[mime] ?? mime;

// libarchive.js 2.0.2 formats
export const ARCHIVES = [
	'application/zip',
	'application/x-tar',
	'application/gzip',
	'application/x-bzip2',
	'application/x-xz',
	'application/x-7z-compressed',
	'application/vnd.rar',
];

// mime prefixes
const ZIP_BASED = [
	'application/vnd.openxmlformats-officedocument.',
	'application/vnd.oasis.opendocument.',
	'application/epub+zip',
	'application/java-archive',
	ERRATA_MIME,
];

export const isZipBased = (mime: string) =>
	ZIP_BASED.some((prefix) => mime.startsWith(prefix));
