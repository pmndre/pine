import type { Meta, StoryObj } from "@storybook/react-vite";
import { ImageLightboxAttachment, ImageLightboxTrigger } from "./image-lightbox.tsx";

function svgDataUrl(width: number, height: number, label: string, panels = 1): string {
	const panelW = Math.floor((width - 40 - (panels - 1) * 20) / panels);
	const rects = Array.from({ length: panels }, (_, i) => {
		const x = 20 + i * (panelW + 20);
		return `<rect x="${x}" y="60" width="${panelW}" height="${height - 80}" rx="12" fill="#232633" stroke="#5de4c7" stroke-opacity="0.35" stroke-width="2"/><text x="${x + panelW / 2}" y="${height / 2 + 20}" fill="#d4e0ec" font-family="ui-monospace,monospace" font-size="28" text-anchor="middle">Panel ${i + 1}</text>`;
	}).join("");
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#171922"/><text x="24" y="40" fill="#9ca2c2" font-family="ui-sans-serif,system-ui" font-size="22">${label} (${width}×${height})</text>${rects}</svg>`;
	return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const meta = {
	title: "Components/ImageLightbox",
	component: ImageLightboxTrigger,
	args: {
		src: svgDataUrl(2400, 900, "Three-panel screenshot", 3),
		alt: "Changes panel — 3 states",
		imageClassName: "block max-h-80 max-w-full cursor-zoom-in rounded-md border",
		draggable: false,
		onAttach: async () => {},
	},
	parameters: { layout: "padded" },
} satisfies Meta<typeof ImageLightboxTrigger>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Wide panoramic screenshot: opens full width at 100% and expands to full viewport when zoomed in. */
export const Wide: Story = {};

/** Tall portrait screenshot: fits vertically without excess horizontal chrome. */
export const Portrait: Story = {
	args: {
		src: svgDataUrl(1080, 2400, "Phone screenshot", 1),
		alt: "Phone screenshot",
	},
};

/** Small image stays at its natural pixel size at 100% without blurring. */
export const Small: Story = {
	args: {
		src: svgDataUrl(220, 160, "Icon", 1),
		alt: "Small preview",
	},
};

/** Vertical Attachment card trigger (as used on owner messages) that opens the full lightbox dialog. */
export const AsAttachment: Story = {
	render: (args) => <ImageLightboxAttachment src={args.src} alt={args.alt} onAttach={args.onAttach} />,
};
