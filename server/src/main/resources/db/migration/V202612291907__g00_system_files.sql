-- 设备抓拍这类系统自己存的附件没有上传人
ALTER TABLE files ALTER COLUMN uploaded_by DROP NOT NULL;
