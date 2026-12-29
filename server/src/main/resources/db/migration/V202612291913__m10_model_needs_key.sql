-- 内网自己部署的模型有的不要密钥，要和“还没填密钥”分开。
ALTER TABLE ai_models ADD COLUMN needs_key boolean NOT NULL DEFAULT true;
CREATE INDEX ix_ai_call_logs_model_time ON ai_call_logs (model_id, created_at);
-- 对话模型同一时间只启用一个，AI 助手用的就是它。
CREATE UNIQUE INDEX uk_ai_models_enabled_chat ON ai_models (kind) WHERE kind = 'CHAT' AND status = 'ENABLED' AND deleted_at IS NULL;
