import type { APIRoute } from 'astro';
import { renderOgImage } from '@lib/og-image';
import { siteDomain } from '../../../site';
import { previewPages } from '../../posts';

export const getStaticPaths = previewPages;

// This image is shared outside Access. Never include post tags or attachments.
export const GET: APIRoute = ({ props }) => renderOgImage({ title: props.title, siteName: siteDomain });
