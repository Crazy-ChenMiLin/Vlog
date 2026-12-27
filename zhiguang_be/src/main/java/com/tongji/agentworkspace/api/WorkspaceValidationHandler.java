package com.tongji.agentworkspace.api;

import com.tongji.common.exception.ErrorCode;
import org.springframework.beans.TypeMismatchException;
import org.springframework.core.annotation.Order;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.HandlerMethodValidationException;

import java.util.Map;

@Order(0)
@RestControllerAdvice(assignableTypes = {WorkspaceConversationController.class, WorkspaceProjectController.class})
public class WorkspaceValidationHandler {
    @ExceptionHandler({HandlerMethodValidationException.class, TypeMismatchException.class,
            HttpMessageNotReadableException.class})
    public ResponseEntity<Map<String, Object>> handleInvalidRequest() {
        return ResponseEntity.badRequest().body(Map.of("code", ErrorCode.BAD_REQUEST.getCode(), "message", "请求参数无效"));
    }
}
