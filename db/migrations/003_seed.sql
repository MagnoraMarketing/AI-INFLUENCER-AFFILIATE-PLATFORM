-- Standard fal.ai endpoints (alle DEAKTIVERET – aktiveres manuelt efter pristjek).
-- expected_units = forventet antal prisenheder pr. generering (fx 5 sekunder video).
INSERT INTO fal_endpoints (endpoint_id, purpose, label, expected_units, default_input, notes) VALUES
 ('fal-ai/kling-video/v2.1/standard/image-to-video','image-to-video','Kling 2.1 Standard (i2v)',5,'{"duration":"5","negative_prompt":"blur, distort, low quality, text, watermark"}','Pris pr. sekund. God realisme og ansigtskonsistens fra referencebillede.'),
 ('fal-ai/minimax/hailuo-02/standard/image-to-video','image-to-video','MiniMax Hailuo-02 Standard (i2v)',6,'{"duration":"6","prompt_optimizer":true}','Pris pr. sekund.'),
 ('fal-ai/ltxv-13b-098-distilled/image-to-video','image-to-video','LTX-Video 13B distilled (i2v, billigst)',5,'{}','Pris pr. sekund. Laveste pris.'),
 ('fal-ai/wan/v2.2-a14b/image-to-video','image-to-video','Wan 2.2 A14B (i2v)',5,'{}','Pris pr. sekund.'),
 ('fal-ai/flux-pulid','text-to-image','FLUX PuLID (ansigtskonsistente referencebilleder)',2.1,'{"image_size":"portrait_16_9"}','Pris pr. megapixel. Laver nye stills med samme ansigt.'),
 ('fal-ai/sync-lipsync/v2','lipsync','Sync Lipsync v2',0.5,'{}','Pris pr. minut. Dyr – brug kun med gratis credits.'),
 ('fal-ai/ffmpeg-api/merge-audio-video','compose','FFmpeg: læg voiceover på video',30,'{}','Pris pr. sekund (meget lav).')
ON CONFLICT (endpoint_id) DO NOTHING;

INSERT INTO users (email, display_name, role) VALUES (NULL, 'Admin', 'admin') ON CONFLICT DO NOTHING;
